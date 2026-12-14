import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import {
  pilotCompanyIds,
  safeSpacePin,
  spaceCanPublish,
} from "../apps/api/dist/spaces-policy.js";
import {
  pilotIds,
  spaceFixture,
  removeSpaceFixture,
} from "./spaces-fixtures.mjs";
const base = process.env.API_TEST_URL || "http://localhost:4101";
assert.match(new URL(process.env.DATABASE_URL).pathname, /_test$/);
assert.ok(["localhost", "127.0.0.1"].includes(new URL(base).hostname));
test("pilot authorization is explicit and rejects names, domains and malformed IDs", () => {
  assert.deepEqual(
    pilotCompanyIds({
      SPACES_ENABLED: "false",
      SPACES_PILOT_COMPANY_IDS: pilotIds.join(","),
    }),
    [],
  );
  assert.deepEqual(
    pilotCompanyIds({
      SPACES_ENABLED: "true",
      SPACES_PILOT_COMPANY_IDS: "sunhub.com,Sunhub,colabb",
    }),
    [],
  );
  assert.deepEqual(
    pilotCompanyIds({
      SPACES_ENABLED: "true",
      SPACES_PILOT_COMPANY_IDS: pilotIds.join(","),
    }),
    pilotIds,
  );
  assert.equal(spaceCanPublish("listener"), false);
  assert.equal(spaceCanPublish("speaker"), true);
  assert.equal(safeSpacePin("https://evil.example/x"), false);
  assert.equal(safeSpacePin("//evil.example"), false);
});
test("private Spaces enforce company membership, host roles and revoked admissions", async () => {
  const db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  const people = [];
  const call = async (person, path, body) => {
    const r = await fetch(base + "/api" + path, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        "Content-Type": "application/json",
        ...(person ? { cookie: "connect_session=" + person.token } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: r.status, body: await r.json() };
  };
  let spaceId;
  try {
    const host = await spaceFixture(db),
      listener = await spaceFixture(db, pilotIds[1], "member", "Jamie Chen"),
      outsider = await spaceFixture(
        db,
        randomUUID(),
        "owner",
        "Same name is not access",
      );
    people.push(host, listener, outsider);
    await db.query("UPDATE companies SET name='Sunhub' WHERE id=$1", [
      outsider.company,
    ]);
    assert.equal((await call(null, "/spaces")).status, 401);
    assert.equal((await call(outsider, "/spaces/access")).body.enabled, false);
    assert.equal((await call(outsider, "/spaces")).status, 404);
    assert.equal(
      (await call(listener, "/spaces", { title: "An unauthorized room" }))
        .status,
      403,
    );
    const create = await call(host, "/spaces", {
      title: "Commercial solar: a private pilot",
      starts_at: new Date(Date.now() + 3600000).toISOString(),
    });
    assert.equal(create.status, 201, JSON.stringify(create.body));
    spaceId = create.body.id;
    assert.equal((await call(outsider, `/spaces/${spaceId}`)).status, 404);
    assert.equal(
      (await call(listener, `/spaces/${spaceId}/reminder`, { enabled: true }))
        .status,
      200,
    );
    assert.equal(
      (await call(listener, `/spaces/${spaceId}/start`, {})).status,
      403,
    );
    assert.equal(
      (await call(host, `/spaces/${spaceId}/start`, {})).status,
      200,
    );
    const notification = await db.query(
      "SELECT 1 FROM user_notifications WHERE user_id=$1 AND source_kind='space' AND source_id=$2",
      [listener.id, spaceId],
    );
    assert.equal(notification.rowCount, 1);
    const alerts = await call(listener, "/notifications?scope=colabb");
    assert.equal(alerts.status, 200);
    assert.ok(
      alerts.body.notifications.some(
        (n) => n.url === `/network/spaces/${spaceId}`,
      ),
    );
    const join = await call(listener, `/spaces/${spaceId}/join`, {});
    assert.equal(join.status, 200);
    const claims = JSON.parse(
      Buffer.from(join.body.token.split(".")[1], "base64url"),
    );
    assert.equal(claims.video.canPublish, false);
    assert.equal(claims.video.canPublishData, false);
    assert.equal(claims.video.roomAdmin, undefined);
    assert.ok(claims.exp - claims.nbf <= 60);
    const validate = (origin) =>
      fetch(
        base +
          "/api/spaces-rtc/rtc/validate?access_token=" +
          encodeURIComponent(join.body.token),
        { headers: origin ? { Origin: origin } : {} },
      );
    assert.equal((await validate()).status, 200);
    const crossOrigin = await validate(base);
    assert.equal(crossOrigin.status, 200);
    assert.equal(crossOrigin.headers.get("access-control-allow-origin"), base);
    assert.equal(
      crossOrigin.headers.get("access-control-allow-credentials"),
      null,
    );
    const untrustedOrigin = await validate("https://untrusted.example");
    assert.equal(untrustedOrigin.status, 403);
    assert.equal(
      untrustedOrigin.headers.get("access-control-allow-origin"),
      null,
    );
    assert.equal(
      (await call(listener, `/spaces/${spaceId}/hand`, { raised: true }))
        .status,
      200,
    );
    assert.equal(
      (
        await call(listener, `/spaces/${spaceId}/participants/${host.id}`, {
          action: "remove",
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await call(host, `/spaces/${spaceId}/participants/${listener.id}`, {
          action: "invite",
        })
      ).status,
      200,
    );
    assert.equal(
      (await call(listener, `/spaces/${spaceId}/decline-mic`, {})).status,
      200,
    );
    const declined = (await call(listener, `/spaces/${spaceId}`)).body;
    assert.equal(declined.me.invited_at, null);
    assert.equal(declined.me.hand_raised_at, null);
    assert.equal(
      (await call(listener, `/spaces/${spaceId}/accept-mic`, {})).status,
      409,
    );
    assert.equal(
      (
        await call(host, `/spaces/${spaceId}/participants/${listener.id}`, {
          action: "invite",
        })
      ).status,
      200,
    );
    assert.equal(
      (await call(listener, `/spaces/${spaceId}/accept-mic`, {})).status,
      200,
    );
    assert.equal(
      (
        await call(host, `/spaces/${spaceId}/participants/${listener.id}`, {
          action: "cohost",
        })
      ).status,
      200,
    );
    assert.equal(
      (await call(listener, `/spaces/${spaceId}/end`, {})).status,
      403,
      "A co-host cannot end the host's room",
    );
    const directory = (await call(host, "/spaces")).body.items.find(
      (s) => s.id === spaceId,
    );
    assert.ok(Array.isArray(directory.speakers));
    assert.equal(directory.speakers[0].id, listener.id);
    const q = await call(listener, `/spaces/${spaceId}/questions`, {
      body: "How do you approach battery retrofits?",
    });
    assert.equal(q.status, 201);
    assert.equal(
      (
        await call(host, `/spaces/${spaceId}/pin`, {
          title: "Unsafe",
          path: "//evil.example",
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await call(host, `/spaces/${spaceId}/participants/${listener.id}`, {
          action: "remove",
        })
      ).status,
      200,
    );
    const removedValidation = await validate(base);
    assert.equal(
      removedValidation.status,
      403,
      "a removed participant cannot reuse an unexpired token",
    );
    assert.equal(
      removedValidation.headers.get("access-control-allow-origin"),
      base,
    );
    assert.equal(
      (await call(listener, `/spaces/${spaceId}/join`, {})).status,
      403,
    );
    assert.equal(
      (
        await call(listener, `/spaces/${spaceId}/questions`, {
          body: "Removed listener",
        })
      ).status,
      403,
    );
    const hostJoin = await call(host, `/spaces/${spaceId}/join`, {});
    assert.equal((await call(host, `/spaces/${spaceId}/end`, {})).status, 200);
    const ended = (await call(host, `/spaces/${spaceId}`)).body;
    assert.equal(ended.status, "ended");
    assert.equal((await call(host, `/spaces/${spaceId}/end`, {})).status, 200);
    assert.equal(
      (await call(host, `/spaces/${spaceId}`)).body.ended_at,
      ended.ended_at,
      "Repeated end is idempotent",
    );
    assert.equal(
      (await call(host, "/spaces")).body.items.some((s) => s.id === spaceId),
      false,
    );

    assert.equal(
      (
        await call(listener, "/notifications?scope=colabb")
      ).body.notifications.some((n) => n.url === `/network/spaces/${spaceId}`),
      false,
    );
    assert.equal(
      (
        await fetch(
          base +
            "/api/spaces-rtc/rtc/validate?access_token=" +
            encodeURIComponent(hostJoin.body.token),
        )
      ).status,
      403,
    );
    const seo = await fetch(base + `/network/spaces/${spaceId}`);
    assert.match(await seo.text(), /noindex/);
    await db.query("DELETE FROM memberships WHERE user_id=$1", [host.id]);
    assert.equal((await call(host, "/spaces/access")).body.enabled, false);
    assert.equal((await call(host, `/spaces/${spaceId}`)).status, 404);
  } finally {
    if (spaceId) await db.query("DELETE FROM spaces WHERE id=$1", [spaceId]);
    await removeSpaceFixture(db, ...people);
    await db.query("DELETE FROM companies WHERE id=$1", [
      people.at(-1)?.company,
    ]);
    await db.end();
  }
});
