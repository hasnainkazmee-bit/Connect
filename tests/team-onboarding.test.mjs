import test from "node:test";
import assert from "node:assert/strict";
import { createHash, createDecipheriv, randomUUID } from "node:crypto";
import pg from "pg";
const base = process.env.API_TEST_URL || "http://localhost:4220";
const database = new URL(process.env.DATABASE_URL);
assert.match(database.pathname, /_test$/);
assert.ok(["localhost", "127.0.0.1"].includes(database.hostname));
assert.ok(["localhost", "127.0.0.1"].includes(new URL(base).hostname));
function client() {
  let cookie = "";
  return async (path, body, method = body === undefined ? "GET" : "POST") => {
    const r = await fetch(base + "/api" + path, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(cookie ? { Cookie: cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const value = r.headers
      .getSetCookie()
      .find((c) => c.startsWith("connect_session="));
    if (value) cookie = value.split(";")[0];
    return { status: r.status, data: await r.json() };
  };
}
function decrypt(value) {
  const data = Buffer.from(value, "base64");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    createHash("sha256").update(process.env.AUTH_TOKEN_SECRET).digest(),
    data.subarray(0, 12),
  );
  decipher.setAuthTag(data.subarray(12, 28));
  return JSON.parse(
    Buffer.concat([
      decipher.update(data.subarray(28)),
      decipher.final(),
    ]).toString(),
  );
}

test("company invitations and join requests preserve identity and explicit access", async (t) => {
  const db = new pg.Pool({ connectionString: database.href });
  const tag = randomUUID().slice(0, 8);
  const domain = `team-${tag}.example.test`;
  const users = [],
    companies = [];
  const password = "Colabb test password 2026!";
  const owner = client(),
    admin = client(),
    person = client(),
    outsider = client(),
    unverified = client();
  async function register(
    api,
    name,
    { company = false, individual = false, verified = true, address } = {},
  ) {
    const r = await api("/auth/register", {
      name,
      email: address || `${name.toLowerCase()}@${domain}`,
      password,
      accountType: individual ? "individual" : "company",
      ...(company ? { companyName: `${name} Team ${tag}` } : {}),
    });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    users.push(r.data.user.id);
    if (r.data.activeCompanyId) companies.push(r.data.activeCompanyId);
    if (verified)
      await db.query("UPDATE users SET email_verified_at=now() WHERE id=$1", [
        r.data.user.id,
      ]);
    return r.data;
  }
  try {
    const O = await register(owner, "Owner", { company: true });
    const A = await register(admin, "Admin");
    const P = await register(person, "Person", { individual: true });
    const X = await register(outsider, "Outsider", {
      company: true,
      address: `outsider@different-${tag}.test`,
    });
    const U = await register(unverified, "Unverified", { verified: false });
    await db.query(
      "INSERT INTO company_claim_domains(company_id,domain,source_url) VALUES($1,$2,$3)",
      [O.activeCompanyId, domain, `https://${domain}`],
    );
    let invite;
    await t.test(
      "invites queue an encrypted, branded email with the inviter and a private join link",
      async () => {
        const r = await owner("/team/invites", {
          email: `new@${domain}`,
          role: "member",
          jobTitle: "Engineer",
        });
        assert.equal(r.status, 201, JSON.stringify(r.data));
        invite = r.data;
        assert.match(invite.invitationUrl, /\/invite\/[a-f0-9]{64}$/);
        assert.match(invite.url, /\/join\//);
        const mail = (
          await db.query("SELECT * FROM email_outbox WHERE team_invite_id=$1", [
            invite.id,
          ])
        ).rows[0];
        assert.ok(mail);
        assert.match(mail.subject, /Owner invited you/);
        const decoded = decrypt(mail.payload_encrypted);
        assert.ok(decoded.text.includes(invite.invitationUrl));
        assert.ok(decoded.html.includes("Join "));
        assert.ok(!mail.payload_encrypted.includes(invite.invitationUrl));
        assert.equal(
          (await owner("/team/invites")).data.find((i) => i.id === invite.id)
            .delivery,
          "queued",
        );
        const preview = await client()(
          "/team/invites/preview/" + invite.invitationUrl.split("/").at(-1),
        );
        assert.equal(preview.data.invited_by_name, "Owner");
        assert.equal(preview.data.account_exists, false);
      },
    );
    await t.test(
      "new invitees create a password and join atomically with no extra company setup",
      async () => {
        const newcomer = client();
        const token = invite.invitationUrl.split("/").at(-1);
        assert.equal(
          (
            await newcomer("/team/invites/" + token + "/register", {
              password: "short",
            })
          ).status,
          400,
        );
        const r = await newcomer("/team/invites/" + token + "/register", {
          password,
        });
        assert.equal(r.status, 201, JSON.stringify(r.data));
        users.push(r.data.user.id);
        assert.equal(r.data.user.email, `new@${domain}`);
        assert.ok(r.data.user.email_verified_at);
        assert.ok(r.data.user.onboarding_completed_at);
        assert.equal(r.data.activeCompanyId, O.activeCompanyId);
        assert.equal(r.data.companies[0].role, "member");
        assert.equal(r.data.companies[0].title, "Engineer");
        assert.equal(
          (await newcomer("/team/invites", { email: "wrong@example.test" }))
            .status,
          403,
        );
        assert.equal(
          (await client()("/team/invites/" + token + "/register", { password }))
            .status,
          404,
        );
      },
    );
    await t.test(
      "individual accounts can accept invitations without duplicate accounts or credential replacement",
      async () => {
        const r = await owner("/team/invites", { email: P.user.email });
        assert.equal(r.status, 201);
        const token = r.data.invitationUrl.split("/").at(-1);
        const oldHash = (
          await db.query("SELECT password_hash FROM users WHERE id=$1", [
            P.user.id,
          ])
        ).rows[0].password_hash;
        assert.equal(
          (
            await client()("/team/invites/" + token + "/register", {
              password: "A different test pass!",
            })
          ).status,
          409,
        );
        assert.equal(
          (await outsider("/team/invites/" + token + "/accept", {})).status,
          403,
        );
        const joined = await person("/team/invites/" + token + "/accept", {});
        assert.equal(joined.status, 200);
        assert.equal(joined.data.user.id, P.user.id);
        assert.equal(joined.data.user.account_type, "company");
        assert.equal(
          (
            await db.query("SELECT password_hash FROM users WHERE id=$1", [
              P.user.id,
            ])
          ).rows[0].password_hash,
          oldHash,
        );
      },
    );
    await t.test(
      "replacement, revoked, expired and archived-company invites cannot create accounts",
      async () => {
        const first = await owner("/team/invites", {
          email: `replace@${domain}`,
        });
        const second = await owner("/team/invites", {
          email: `replace@${domain}`,
        });
        assert.notEqual(first.data.invitationUrl, second.data.invitationUrl);
        assert.equal(
          (
            await client()(
              "/team/invites/" +
                first.data.invitationUrl.split("/").at(-1) +
                "/register",
              { password },
            )
          ).status,
          404,
        );
        assert.equal(
          (await owner("/team/invites/" + second.data.id, undefined, "DELETE"))
            .status,
          200,
        );
        assert.equal(
          (
            await client()(
              "/team/invites/" +
                second.data.invitationUrl.split("/").at(-1) +
                "/register",
              { password },
            )
          ).status,
          404,
        );
        const expired = await owner("/team/invites", {
          email: `expired@${domain}`,
        });
        await db.query(
          "UPDATE team_invites SET expires_at=now()-interval '1 second' WHERE id=$1",
          [expired.data.id],
        );
        assert.equal(
          (
            await client()(
              "/team/invites/preview/" +
                expired.data.invitationUrl.split("/").at(-1),
            )
          ).status,
          404,
        );
        const archived = await outsider("/team/invites", {
          email: `archived@${domain}`,
        });
        await db.query(
          "UPDATE companies SET profile_archived_at=now() WHERE id=$1",
          [X.activeCompanyId],
        );
        assert.equal(
          (
            await client()(
              "/team/invites/" +
                archived.data.invitationUrl.split("/").at(-1) +
                "/register",
              { password },
            )
          ).status,
          404,
        );
        await db.query(
          "UPDATE companies SET profile_archived_at=NULL WHERE id=$1",
          [X.activeCompanyId],
        );
      },
    );
    await t.test(
      "verified domains suggest companies but never grant membership",
      async () => {
        const options = await admin("/onboarding/teams");
        assert.equal(options.status, 200, JSON.stringify(options.data));
        const found = options.data.companies.find(
          (c) => c.id === O.activeCompanyId,
        );
        assert.ok(found?.domain_match);
        assert.equal(found.member, false);
        assert.equal(found.can_request, true);
        // Sunhub and other managed teams may have a website but no curated claim
        // domain record. That is sufficient for a suggestion, never for access.
        await db.query(
          "DELETE FROM company_claim_domains WHERE company_id=$1 AND domain=$2",
          [O.activeCompanyId, domain],
        );
        await db.query("UPDATE companies SET website=$2 WHERE id=$1", [
          O.activeCompanyId,
          `https://business.${domain}/about`,
        ]);
        const websiteMatch = await admin("/onboarding/teams");
        assert.ok(
          websiteMatch.data.companies.find((c) => c.id === O.activeCompanyId)
            ?.domain_match,
        );
        await db.query(
          "INSERT INTO company_claim_domains(company_id,domain,source_url) VALUES($1,$2,$3)",
          [O.activeCompanyId, domain, `https://${domain}`],
        );
        assert.equal((await unverified("/onboarding/teams")).status, 403);
        assert.equal(
          (await outsider("/onboarding/teams")).data.companies.some(
            (c) => c.id === O.activeCompanyId,
          ),
          false,
        );
        const gmail = client();
        const G = await register(gmail, "Personal", {
          individual: true,
          address: `${tag}@gmail.com`,
        });
        await db.query(
          "INSERT INTO company_claim_domains(company_id,domain,source_url) VALUES($1,'gmail.com','https://example.test')",
          [O.activeCompanyId],
        );
        const personal = await gmail("/onboarding/teams");
        assert.equal(personal.data.domain, null);
        assert.equal(
          personal.data.companies.some((c) => c.id === O.activeCompanyId),
          false,
        );
        assert.ok(
          (
            await gmail(
              "/onboarding/teams?q=" + encodeURIComponent(O.companies[0].name),
            )
          ).data.companies.some((c) => c.id === O.activeCompanyId),
        );
      },
    );
    let request;
    await t.test(
      "requests are deduplicated, scoped, and notify company admins",
      async () => {
        assert.equal(
          (
            await unverified(
              "/companies/" + O.activeCompanyId + "/join-requests",
              {},
            )
          ).status,
          403,
        );
        const r = await admin(
          "/companies/" + O.activeCompanyId + "/join-requests",
          { message: "I work in engineering." },
        );
        assert.equal(r.status, 201, JSON.stringify(r.data));
        request = r.data;
        const again = await admin(
          "/companies/" + O.activeCompanyId + "/join-requests",
          {},
        );
        assert.equal(again.data.id, request.id);
        assert.equal(
          (
            await db.query(
              "SELECT count(*)::int AS n FROM memberships WHERE user_id=$1",
              [A.user.id],
            )
          ).rows[0].n,
          0,
        );
        assert.equal((await owner("/team/join-requests")).data.length, 1);
        assert.equal((await outsider("/team/join-requests")).data.length, 0);
        assert.equal(
          (
            await outsider("/team/join-requests/" + request.id + "/review", {
              decision: "approve",
            })
          ).status,
          404,
        );
        assert.equal(
          (
            await person("/team/join-requests/" + request.id + "/review", {
              decision: "approve",
            })
          ).status,
          403,
        );
        assert.ok(
          (await owner("/notifications?scope=colabb")).data.notifications.some(
            (n) =>
              n.type === "team_join_request" &&
              n.url.includes("/settings/team"),
          ),
        );
        assert.equal(
          (
            await db.query(
              "SELECT count(*)::int AS n FROM email_outbox WHERE recipient=$1 AND subject LIKE '%requested to join%'",
              [O.user.email],
            )
          ).rows[0].n,
          1,
        );
        assert.equal(
          (await admin("/onboarding/teams")).data.requests[0].request_id,
          request.id,
        );
      },
    );
    await t.test(
      "approval creates member access, sends the outcome and leaves the active company to the user",
      async () => {
        const r = await owner("/team/join-requests/" + request.id + "/review", {
          decision: "approve",
          role: "owner",
        });
        assert.equal(r.status, 200, JSON.stringify(r.data));
        assert.equal(
          (
            await owner("/team/join-requests/" + request.id + "/review", {
              decision: "approve",
            })
          ).status,
          200,
        );
        assert.equal(
          (
            await owner("/team/join-requests/" + request.id + "/review", {
              decision: "decline",
            })
          ).status,
          409,
        );
        const session = await admin("/session");
        assert.equal(session.data.activeCompanyId, null);
        assert.equal(session.data.companies[0].role, "member");
        assert.ok(session.data.user.onboarding_completed_at);
        assert.ok(
          (await admin("/notifications?scope=colabb")).data.notifications.some(
            (n) => n.type === "team_request_reviewed",
          ),
        );
        assert.equal((await owner("/team/join-requests")).data.length, 0);
        assert.equal(
          (await admin("/session/company", { companyId: O.activeCompanyId }))
            .status,
          200,
        );
      },
    );
    await t.test(
      "pending users can browse, cancel, and retry; decline cannot leak or grant access",
      async () => {
        const candidate = client();
        const C = await register(candidate, "Candidate");
        const r = await candidate(
          "/companies/" + O.activeCompanyId + "/join-requests",
          {},
        );
        assert.equal(r.status, 201);
        assert.equal(
          (
            await outsider(
              "/team/join-requests/" + r.data.id,
              undefined,
              "DELETE",
            )
          ).status,
          404,
        );
        assert.equal(
          (
            await candidate(
              "/team/join-requests/" + r.data.id,
              undefined,
              "DELETE",
            )
          ).status,
          200,
        );
        assert.equal(
          (
            await owner("/team/join-requests/" + r.data.id + "/review", {
              decision: "approve",
            })
          ).status,
          409,
        );
        const pending = await candidate(
          "/companies/" + O.activeCompanyId + "/join-requests",
          {},
        );
        assert.equal(pending.status, 201);
        const browse = await candidate("/onboarding/complete", {
          browse: true,
        });
        assert.equal(browse.status, 200);
        assert.equal(browse.data.user.account_type, "individual");
        assert.ok(browse.data.user.onboarding_completed_at);
        assert.equal(
          (
            await owner("/team/join-requests/" + pending.data.id + "/review", {
              decision: "decline",
            })
          ).status,
          200,
        );
        assert.equal((await candidate("/session")).data.companies.length, 0);
        assert.equal(
          (
            await candidate(
              "/companies/" + O.activeCompanyId + "/join-requests",
              {},
            )
          ).status,
          429,
        );
      },
    );
    await t.test(
      "joining another company does not overwrite an existing company profile",
      async () => {
        const individual = client();
        const I = await register(individual, "Entrepreneur", {
          individual: true,
        });
        assert.equal(
          (await individual("/account/company-mode", {})).status,
          200,
        );
        const created = await individual("/onboarding/company", {
          name: `New Business ${tag}`,
          type: "Developer",
          location: "Ohio",
          createNew: true,
        });
        assert.equal(created.status, 200, JSON.stringify(created.data));
        companies.push(created.data.activeCompanyId);
        const other = await individual("/onboarding/company", {
          name: `Second Business ${tag}`,
          type: "Installer",
          location: "Ohio",
          createNew: true,
        });
        assert.equal(other.status, 200, JSON.stringify(other.data));
        companies.push(other.data.activeCompanyId);
        assert.notEqual(
          created.data.activeCompanyId,
          other.data.activeCompanyId,
        );
        assert.equal(other.data.companies.length, 2);
      },
    );
  } finally {
    await db.query(
      "DELETE FROM email_outbox WHERE recipient LIKE $1 OR recipient=$2",
      [`%@${domain}`, `${tag}@gmail.com`],
    );
    await db.query(
      "DELETE FROM team_invites WHERE company_id=ANY($1::uuid[])",
      [companies],
    );
    await db.query("DELETE FROM companies WHERE id=ANY($1::uuid[])", [
      companies,
    ]);
    await db.query("DELETE FROM users WHERE id=ANY($1::uuid[])", [users]);
    await db.end();
  }
});
