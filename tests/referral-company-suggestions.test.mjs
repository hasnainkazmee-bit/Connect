import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID, createHash, createDecipheriv } from "node:crypto";
import pg from "pg";

const base = process.env.API_TEST_URL;
const database = new URL(process.env.DATABASE_URL);
assert.match(database.pathname, /_test$/);
assert.ok(["localhost", "127.0.0.1"].includes(database.hostname));
assert.ok(["localhost", "127.0.0.1"].includes(new URL(base).hostname));
function client() {
  let cookie = "";
  return async (path, body) => {
    const r = await fetch(base + "/api" + path, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        "Content-Type": "application/json",
        ...(cookie ? { Cookie: cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const c = r.headers
      .getSetCookie()
      .find((v) => v.startsWith("connect_session="));
    if (c) cookie = c.split(";")[0];
    return { status: r.status, data: await r.json(), headers: r.headers };
  };
}
test("email-domain suggestions remain discovery hints throughout invitation and signup", async (t) => {
  const db = new pg.Pool({ connectionString: database.href });
  const tag = randomUUID().slice(0, 8),
    domain = `business-${tag}.example.test`;
  const users = [],
    companies = [];
  const owner = client(),
    guest = client();
  const password = "Referral company suggestion test!";
  async function listing(name, website = `https://${domain}`) {
    const c = (
      await db.query(
        "INSERT INTO companies(name,slug,listing_status,website) VALUES($1,$2,'unclaimed',$3) RETURNING id,name",
        [name + " " + tag, "suggest-" + randomUUID(), website],
      )
    ).rows[0];
    companies.push(c.id);
    return c;
  }
  async function tokenFor(id) {
    const value = (
      await db.query(
        "SELECT payload_encrypted FROM email_outbox WHERE referral_id=$1",
        [id],
      )
    ).rows[0].payload_encrypted;
    const bytes = Buffer.from(value, "base64");
    const decipher = createDecipheriv(
      "aes-256-gcm",
      createHash("sha256").update(process.env.AUTH_TOKEN_SECRET).digest(),
      bytes.subarray(0, 12),
    );
    decipher.setAuthTag(bytes.subarray(12, 28));
    return JSON.parse(
      Buffer.concat([
        decipher.update(bytes.subarray(28)),
        decipher.final(),
      ]).toString(),
    ).text.match(/\/welcome\/([a-f0-9]{64})/)[1];
  }
  try {
    const registered = await owner("/auth/register", {
      name: "Inviting Owner",
      email: `owner@${tag}.example.test`,
      password,
      companyName: "Referring Business " + tag,
    });
    assert.equal(registered.status, 201);
    users.push(registered.data.user.id);
    const ownId = registered.data.activeCompanyId;
    companies.push(ownId);
    assert.equal(
      (await owner("/referrals/company-suggestions?domain=" + domain)).status,
      403,
    );
    await db.query(
      "UPDATE users SET email_verified_at=now(),onboarding_completed_at=now() WHERE id=$1",
      [users[0]],
    );
    const official = await listing(
      "Official Business",
      "https://elsewhere.example.test",
    );
    await db.query(
      "INSERT INTO company_claim_domains(company_id,domain,source_url) VALUES($1,$2,$3)",
      [official.id, domain, "https://" + domain],
    );
    const website = await listing(
      "Website Business",
      `HTTPS://WWW.${domain.toUpperCase()}:443/about?ref=directory`,
    );
    const demo = await listing("Demo"),
      archived = await listing("Archived");
    await db.query("UPDATE companies SET is_demo=true WHERE id=$1", [demo.id]);
    await db.query(
      "UPDATE companies SET profile_archived_at=now() WHERE id=$1",
      [archived.id],
    );
    await db.query("UPDATE companies SET website=$2 WHERE id=$1", [
      ownId,
      "https://" + domain,
    ]);
    const other = await listing("Unrelated", "https://not-" + domain);
    await listing("Personal email false match", "https://gmail.com");
    await t.test(
      "authorized lookup matches sourced domains and websites without personal-email or hidden profiles",
      async () => {
        assert.equal(
          (await guest("/referrals/company-suggestions?domain=" + domain))
            .status,
          401,
        );
        const result = await owner(
          "/referrals/company-suggestions?domain=" + domain.toUpperCase(),
        );
        assert.equal(result.status, 200, JSON.stringify(result.data));
        assert.match(result.headers.get("cache-control"), /no-store/);
        assert.equal(result.data.domain, domain);
        assert.deepEqual(
          result.data.companies.map((c) => c.id),
          [official.id, website.id],
        );
        assert.ok(
          result.data.companies.every((c) => !Object.hasOwn(c, "email")),
        );
        assert.deepEqual(
          (await owner("/referrals/company-suggestions?domain=gmail.com")).data
            .companies,
          [],
        );
        assert.deepEqual(
          (
            await owner(
              "/referrals/company-suggestions?domain=missing.example.test",
            )
          ).data.companies,
          [],
        );
        assert.equal(
          (
            await owner(
              "/referrals/company-suggestions?domain=bad%25.example.test",
            )
          ).status,
          400,
        );
      },
    );
    await t.test(
      "only a current match can be saved; a suggestion grants no membership or claim",
      async () => {
        for (const suggestedCompanyId of [
          other.id,
          demo.id,
          archived.id,
          ownId,
        ]) {
          assert.equal(
            (
              await owner("/referrals", {
                firstName: "Jamie",
                email: `jamie@${domain}`,
                suggestedCompanyId,
              })
            ).status,
            409,
          );
        }
        const invitation = await owner("/referrals", {
          firstName: "Jamie",
          email: `jamie@${domain}`,
          suggestedCompanyId: website.id,
        });
        assert.equal(invitation.status, 201, JSON.stringify(invitation.data));
        const token = await tokenFor(invitation.data.id);
        assert.equal(
          (await guest("/referrals/preview/" + token)).data.suggested_company
            .id,
          website.id,
        );
        const saved = (
          await db.query(
            "SELECT suggested_company_id,setup_company_id,qualified_at FROM company_referrals WHERE id=$1",
            [invitation.data.id],
          )
        ).rows[0];
        assert.equal(saved.suggested_company_id, website.id);
        assert.equal(saved.setup_company_id, null);
        assert.equal(saved.qualified_at, null);
        const signup = await guest(`/referrals/invitation/${token}/register`, {
          name: "Jamie",
          password,
          referralCompany: { kind: "claim", companyId: website.id },
        });
        assert.equal(signup.status, 201, JSON.stringify(signup.data));
        users.push(signup.data.user.id);
        assert.equal(signup.data.referralSetup.status, "review_required");
        assert.equal(
          (
            await db.query("SELECT 1 FROM memberships WHERE company_id=$1", [
              website.id,
            ])
          ).rowCount,
          0,
        );
        assert.equal(
          (await owner("/referrals")).data.items.find(
            (i) => i.id === invitation.data.id,
          ).suggested_company_name,
          website.name,
        );
      },
    );
    await t.test(
      "recipients can choose another company; stale matches disappear and can be skipped",
      async () => {
        const invitation = await owner("/referrals", {
          firstName: "Taylor",
          email: `taylor@${domain}`,
          suggestedCompanyId: official.id,
        });
        assert.equal(invitation.status, 201, JSON.stringify(invitation.data));
        const token = await tokenFor(invitation.data.id),
          anotherGuest = client();
        const signup = await anotherGuest(
          `/referrals/invitation/${token}/register`,
          {
            name: "Taylor",
            password,
            referralCompany: {
              kind: "create",
              name: "Another Independent Business " + tag,
            },
          },
        );
        assert.equal(signup.status, 201, JSON.stringify(signup.data));
        users.push(signup.data.user.id);
        companies.push(signup.data.activeCompanyId);
        assert.notEqual(signup.data.activeCompanyId, official.id);
        await db.query(
          "UPDATE companies SET profile_archived_at=now() WHERE id=$1",
          [official.id],
        );
        assert.equal(
          (await anotherGuest("/referrals/preview/" + token)).data
            .suggested_company,
          null,
        );
        assert.equal(
          (
            await owner("/referrals", {
              firstName: "Stale",
              email: `stale@${domain}`,
              suggestedCompanyId: official.id,
            })
          ).status,
          409,
        );
        const skipped = await owner("/referrals", {
          firstName: "Unknown",
          email: `unknown@${domain}`,
          suggestedCompanyId: null,
        });
        assert.equal(skipped.status, 201);
        assert.equal(
          (
            await db.query(
              "SELECT suggested_company_id FROM company_referrals WHERE id=$1",
              [skipped.data.id],
            )
          ).rows[0].suggested_company_id,
          null,
        );
      },
    );
  } finally {
    await db.query("DELETE FROM companies WHERE id=ANY($1::uuid[])", [
      companies.filter(Boolean),
    ]);
    await db.query("DELETE FROM users WHERE id=ANY($1::uuid[])", [users]);
    await db.end();
  }
});
