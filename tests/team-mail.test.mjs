import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:net";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import pg from "pg";
const database = new URL(process.env.DATABASE_URL);
assert.match(database.pathname, /_test$/);
assert.ok(["localhost", "127.0.0.1"].includes(database.hostname));

test("invitation email is delivered over SMTP as text and HTML and revoked team and company referral links are not sent", async () => {
  const messages = [];
  const sockets = new Set();
  const smtp = createServer((socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.write("220 localhost ESMTP test\r\n");
    let buffer = "",
      data = false,
      message = "";
    socket.on("data", (chunk) => {
      buffer += chunk.toString();
      let at;
      while ((at = buffer.indexOf("\r\n")) >= 0) {
        const line = buffer.slice(0, at);
        buffer = buffer.slice(at + 2);
        if (data) {
          if (line === ".") {
            messages.push(message);
            message = "";
            data = false;
            socket.write("250 queued\r\n");
          } else message += line + "\r\n";
          continue;
        }
        if (/^EHLO|^HELO/.test(line))
          socket.write("250-localhost\r\n250 SIZE 10000000\r\n");
        else if (line === "DATA") {
          data = true;
          socket.write("354 End with dot\r\n");
        } else if (line === "QUIT") {
          socket.end("221 Bye\r\n");
        } else socket.write("250 OK\r\n");
      }
    });
  });
  smtp.listen(0, "127.0.0.1");
  await once(smtp, "listening");
  process.env.SMTP_HOST = "127.0.0.1";
  process.env.SMTP_PORT = String(smtp.address().port);
  process.env.SMTP_REQUIRE_TLS = "false";
  process.env.SMTP_SECURE = "false";
  process.env.SMTP_USER = "";
  process.env.MAIL_FROM = "Colabb <test@colabb.example.test>";
  const db = new pg.Pool({ connectionString: database.href });
  const { pool, tx } = await import("../apps/api/dist/db.js");
  const { queueAccountMail, accountEmail, flushMail } =
    await import("../apps/api/dist/mail.js");
  const suffix = randomUUID();
  let company;
  let registeredUser;
  try {
    // Only the test database is used. Defer earlier test fixtures so this test can
    // assert exactly which messages the real mail worker attempts to deliver.
    await db.query(
      "UPDATE email_outbox SET available_at=now()+interval '1 hour' WHERE sent_at IS NULL",
    );
    company = (
      await db.query(
        "INSERT INTO companies(name,slug) VALUES($1,$2) RETURNING id",
        ["Mail Test " + suffix, "mail-" + suffix],
      )
    ).rows[0].id;
    const invite = (
      await db.query(
        "INSERT INTO team_invites(token_hash,company_id,email,role,expires_at) VALUES($1,$2,$3,'member',now()+interval '1 day') RETURNING id",
        ["f".repeat(64), company, "recipient-" + suffix + "@example.test"],
      )
    ).rows[0].id;
    const revoked = (
      await db.query(
        "INSERT INTO team_invites(token_hash,company_id,email,role,expires_at,revoked_at) VALUES($1,$2,$3,'member',now()+interval '1 day',now()) RETURNING id",
        ["e".repeat(64), company, "revoked-" + suffix + "@example.test"],
      )
    ).rows[0].id;
    await tx(async (connection) => {
      await queueAccountMail(
        connection,
        "recipient-" + suffix + "@example.test",
        "Alex invited you to Solar Team",
        accountEmail(
          "Alex invited you to Solar Team.",
          "Create your password to join the team.",
          "https://colabb.sunhub.com/invite/test-only",
          "Join Solar Team",
        ),
        new Date(Date.now() + 86400000),
        invite,
      );
      await queueAccountMail(
        connection,
        "revoked-" + suffix + "@example.test",
        "Do not send revoked invite",
        accountEmail(
          "Revoked",
          "Must not deliver",
          "https://example.test",
          "Join",
        ),
        new Date(Date.now() + 86400000),
        revoked,
      );
    });
    const referralIds = [];
    await tx(async (connection) => {
      for (const state of ["active", "withdrawn", "declined", "accepted", "registered"]) {
        if (state === "registered") registeredUser = (await connection.query("INSERT INTO users(name,email,password_hash) VALUES('Existing member',$1,'test-only-unusable-password') RETURNING id", [`${state}-${suffix}@example.test`])).rows[0].id;
        const referral = (
          await connection.query(
            "INSERT INTO company_referrals(company_id,email,first_name,token_hash,expires_at,revoked_at,declined_at,accepted_at) VALUES($1,$2,'Jamie',$3,now()+interval '1 day',CASE WHEN $4='withdrawn' THEN now() END,CASE WHEN $4='declined' THEN now() END,CASE WHEN $4='accepted' THEN now() END) RETURNING id",
            [company, `${state}-${suffix}@example.test`, randomUUID(), state],
          )
        ).rows[0].id;
        referralIds.push(referral);
        const outbox = await queueAccountMail(
          connection,
          `${state}-${suffix}@example.test`,
          "Alex from Solar Team invited you to Colabb",
          accountEmail(
            "Alex from Solar Team invited you to Colabb.",
            "Join with your own independent company.",
            "https://colabb.sunhub.com/welcome/test-only",
            "Join Colabb",
          ),
          new Date(Date.now() + 86400000),
        );
        await connection.query(
          "UPDATE email_outbox SET referral_id=$2 WHERE id=$1",
          [outbox, referral],
        );
      }
    });
    await flushMail();
    assert.equal(messages.length, 2);
    assert.ok(messages.some((m) => m.includes("Alex from Solar Team")));
    const referralMail = (
      await db.query(
        "SELECT sent_at,payload_encrypted FROM email_outbox WHERE referral_id=ANY($1::uuid[])",
        [referralIds],
      )
    ).rows;
    assert.equal(referralMail.filter((m) => m.sent_at).length, 1);
    assert.ok(referralMail.every((m) => m.payload_encrypted === null));
    assert.match(messages[0], /multipart\/alternative/);
    assert.match(messages[0], /From: Colabb <test@colabb.example.test>/);
    assert.match(messages[0], /text\/plain/);
    assert.match(messages[0], /text\/html/);
    assert.match(messages[0], /Alex invited you/);
    const row = (
      await db.query(
        "SELECT sent_at,payload_encrypted FROM email_outbox WHERE team_invite_id=$1",
        [invite],
      )
    ).rows[0];
    assert.ok(row.sent_at);
    assert.equal(row.payload_encrypted, null);
    const cancelled = (
      await db.query(
        "SELECT sent_at,payload_encrypted FROM email_outbox WHERE team_invite_id=$1",
        [revoked],
      )
    ).rows[0];
    assert.equal(cancelled.sent_at, null);
    assert.equal(cancelled.payload_encrypted, null);
  } finally {
    if (company) {
      await db.query("DELETE FROM team_invites WHERE company_id=$1", [company]);
      await db.query("DELETE FROM companies WHERE id=$1", [company]);
    }
    if (registeredUser) await db.query("DELETE FROM users WHERE id=$1", [registeredUser]);
    await db.end();
    await pool.end();
    for (const socket of sockets) socket.destroy();
    await new Promise((resolve) => smtp.close(resolve));
  }
});
