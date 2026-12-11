import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID, createHash, createDecipheriv } from "node:crypto";
import pg from "pg";
const database = new URL(process.env.DATABASE_URL);
const base = process.env.API_TEST_URL;
assert.match(database.pathname, /_test$/);
assert.ok(["localhost", "127.0.0.1"].includes(database.hostname));
assert.ok(["localhost", "127.0.0.1"].includes(new URL(base).hostname));
function client() {
  let cookie = "";
  return async (path, body) => {
    const response = await fetch(base + "/api" + path, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        "Content-Type": "application/json",
        ...(cookie ? { Cookie: cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const value = response.headers
      .getSetCookie()
      .find((c) => c.startsWith("connect_session="));
    if (value) cookie = value.split(";")[0];
    return { status: response.status, data: await response.json() };
  };
}
function decrypt(value) {
  const bytes = Buffer.from(value, "base64");
  const cipher = createDecipheriv(
    "aes-256-gcm",
    createHash("sha256").update(process.env.AUTH_TOKEN_SECRET).digest(),
    bytes.subarray(0, 12),
  );
  cipher.setAuthTag(bytes.subarray(12, 28));
  return JSON.parse(
    Buffer.concat([
      cipher.update(bytes.subarray(28)),
      cipher.final(),
    ]).toString(),
  );
}
test("company-first referral signup preserves attribution, ownership checks and existing-member exclusions", async (t) => {
  const db = new pg.Pool({ connectionString: database.href });
  const tag = randomUUID().slice(0, 8),
    users = [],
    companies = [];
  const password = "Company first referral test 2026!";
  const owner = client();
  async function register(api, name, extra = {}) {
    const result = await api("/auth/register", {
      name,
      email: `${name.toLowerCase()}@${tag}.example.test`,
      password,
      ...extra,
    });
    if (result.status === 201) {
      users.push(result.data.user.id);
      if (result.data.activeCompanyId)
        companies.push(result.data.activeCompanyId);
    }
    return result;
  }
  async function company(name, domain) {
    const c = (
      await db.query(
        "INSERT INTO companies(name,slug,listing_status,website) VALUES($1,$2,'unclaimed',$3) RETURNING id,name",
        [name + " " + tag, "select-" + randomUUID(), "https://" + domain],
      )
    ).rows[0];
    companies.push(c.id);
    await db.query(
      "INSERT INTO company_claim_domains(company_id,domain,source_url) VALUES($1,$2,$3)",
      [c.id, domain, "https://" + domain],
    );
    return c;
  }
  async function invitation(email) {
    const r = await owner("/referrals", { email, firstName: "Jamie" });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    const row = (
      await db.query(
        "SELECT payload_encrypted FROM email_outbox WHERE referral_id=$1",
        [r.data.id],
      )
    ).rows[0];
    return {
      id: r.data.id,
      token: decrypt(row.payload_encrypted).text.match(
        /\/welcome\/([a-f0-9]{64})/,
      )[1],
    };
  }
  async function verify(api, session) {
    let id = session.challengeId;
    if (!id)
      id = (await api("/auth/verification/request", {})).data.challengeId;
    const row = (
      await db.query(
        "SELECT payload_encrypted FROM email_outbox WHERE recipient=$1 AND referral_id IS NULL ORDER BY created_at DESC LIMIT 1",
        [session.user.email],
      )
    ).rows[0];
    const code = decrypt(row.payload_encrypted).text.match(/\b\d{6}\b/)[0];
    assert.equal(
      (await api("/auth/verification/confirm", { challengeId: id, code }))
        .status,
      200,
    );
  }
  try {
    const O = await register(owner, "Owner", {
      companyName: "Referrer " + tag,
    });
    assert.equal(O.status, 201);
    await db.query(
      "UPDATE users SET email_verified_at=now(),onboarding_completed_at=now() WHERE id=$1",
      [O.data.user.id],
    );
    const link = (await owner("/referrals/share-link", {})).data.url
      .split("/")
      .at(-1);
    await t.test(
      "new company is created with the account, signed in, then opened after verification",
      async () => {
        const api = client();
        const result = await register(api, "New", {
          referralLinkCode: link,
          referralCompany: { kind: "create", name: "New installer " + tag },
        });
        assert.equal(result.status, 201, JSON.stringify(result.data));
        assert.equal(result.data.companies.length, 1);
        assert.equal(result.data.referralSetup.status, "verify_email");
        assert.equal(result.data.user.email_verified_at, null);
        assert.equal((await api("/session")).data.user.id, result.data.user.id);
        assert.equal(
          (await api("/referrals/company-setup")).data.setup.company.id,
          result.data.activeCompanyId,
        );
        await verify(api, result.data);
        const finish = await api("/referrals/company-setup", {});
        assert.equal(finish.status, 200, JSON.stringify(finish.data));
        assert.equal(finish.data.referralSetup.status, "ready");
        assert.ok(finish.data.user.onboarding_completed_at);
        assert.equal(
          (await api("/referrals/company-setup", {})).data.activeCompanyId,
          result.data.activeCompanyId,
        );
        assert.equal(
          (
            await db.query(
              "SELECT count(*)::int AS n FROM memberships WHERE user_id=$1",
              [result.data.user.id],
            )
          ).rows[0].n,
          1,
        );
      },
    );
    await t.test(
      "claim waits for verified sourced domain and resumes without repeating company selection",
      async () => {
        const c = await company("Claim solar", tag + ".example.test");
        const api = client();
        const result = await register(api, "Claim", {
          referralLinkCode: link,
          referralCompany: { kind: "claim", companyId: c.id },
        });
        assert.equal(result.status, 201, JSON.stringify(result.data));
        assert.equal(result.data.activeCompanyId, null);
        assert.equal(result.data.companies.length, 0);
        assert.equal(
          (await api("/referrals/company-setup", {})).data.referralSetup.status,
          "verify_email",
        );
        assert.equal(
          (
            await db.query("SELECT listing_status FROM companies WHERE id=$1", [
              c.id,
            ])
          ).rows[0].listing_status,
          "unclaimed",
        );
        await verify(api, result.data);
        const results = await Promise.all([
          api("/referrals/company-setup", {}),
          api("/referrals/company-setup", {}),
        ]);
        for (const r of results) {
          assert.equal(r.status, 200, JSON.stringify(r.data));
          assert.equal(r.data.activeCompanyId, c.id);
          assert.equal(r.data.referralSetup.status, "ready");
        }
        assert.equal(
          (
            await db.query(
              "SELECT count(*)::int AS n FROM company_claims WHERE company_id=$1 AND status='approved'",
              [c.id],
            )
          ).rows[0].n,
          1,
        );
      },
    );
    await t.test(
      "email invitation can claim immediately with verified work email and keep attribution",
      async () => {
        const domain = "private-" + tag + ".example.test";
        const c = await company("Private solar", domain);
        const invite = await invitation("jamie@" + domain);
        const api = client();
        const r = await api(
          "/referrals/invitation/" + invite.token + "/register",
          {
            name: "Jamie",
            password,
            referralCompany: { kind: "claim", companyId: c.id },
          },
        );
        assert.equal(r.status, 201, JSON.stringify(r.data));
        users.push(r.data.user.id);
        assert.equal(r.data.activeCompanyId, c.id);
        assert.equal(r.data.referralSetup.status, "ready");
        assert.ok(r.data.user.email_verified_at);
        assert.ok(r.data.user.onboarding_completed_at);
        assert.equal(
          (
            await db.query(
              "SELECT accepted_user_id FROM company_referrals WHERE id=$1",
              [invite.id],
            )
          ).rows[0].accepted_user_id,
          r.data.user.id,
        );
      },
    );
    await t.test(
      "different domain requires review and managed companies require approval",
      async () => {
        const c = await company(
          "Review solar",
          "different-" + tag + ".example.test",
        );
        const api = client();
        const r = await register(api, "Review", {
          referralLinkCode: link,
          referralCompany: { kind: "claim", companyId: c.id },
        });
        assert.equal(r.status, 201);
        await verify(api, r.data);
        const finish = await api("/referrals/company-setup", {});
        assert.equal(finish.data.referralSetup.status, "review_required");
        assert.equal(finish.data.activeCompanyId, null);
        const managed = await register(client(), "Manager", {
          companyName: "Managed solar " + tag,
        });
        const newcomer = client();
        const joined = await register(newcomer, "Employee", {
          referralLinkCode: link,
          referralCompany: {
            kind: "join",
            companyId: managed.data.activeCompanyId,
          },
        });
        assert.equal(joined.status, 201);
        await verify(newcomer, joined.data);
        assert.equal(
          (await newcomer("/referrals/company-setup", {})).data.referralSetup
            .status,
          "join_required",
        );
        assert.equal((await newcomer("/session")).data.companies.length, 0);
      },
    );
    await t.test(
      "already registered people cannot be invited, referred, or sent a reminder",
      async () => {
        const existing = client();
        const r = await register(existing, "Existing", {
          accountType: "individual",
        });
        const rejected = await owner("/referrals", {
          firstName: "Existing",
          email: r.data.user.email,
        });
        assert.equal(rejected.status, 409);
        assert.match(rejected.data.error, /already has a Colabb account/);
        assert.equal(
          (await existing("/referral-links/" + link + "/accept", {})).status,
          409,
        );
        const email = "late@" + tag + ".example.test",
          invite = await invitation(email),
          late = client();
        await register(late, "Late", { email });
        assert.equal(
          (await late("/referrals/invitation/" + invite.token + "/accept", {}))
            .status,
          409,
        );
        assert.equal(
          (await owner("/referrals/" + invite.id + "/resend", {})).status,
          409,
        );
        assert.equal(
          (
            await db.query(
              "SELECT accepted_user_id FROM company_referrals WHERE id=$1",
              [invite.id],
            )
          ).rows[0].accepted_user_id,
          null,
        );
      },
    );
    await t.test(
      "duplicate and archived selections cannot create duplicate profiles or stranded accounts",
      async () => {
        const c = await company("Duplicate solar", tag + ".example.test");
        const api = client();
        const duplicate = await register(api, "Duplicate", {
          referralLinkCode: link,
          referralCompany: { kind: "create", name: c.name },
        });
        assert.equal(duplicate.status, 409);
        assert.match(duplicate.data.error, /already has a profile/);
        assert.equal(
          (
            await db.query("SELECT 1 FROM users WHERE email=$1", [
              "duplicate@" + tag + ".example.test",
            ])
          ).rowCount,
          0,
        );
        await db.query(
          "UPDATE companies SET profile_archived_at=now() WHERE id=$1",
          [c.id],
        );
        const matches = await api(
          "/directory/matches?q=" + encodeURIComponent(c.name),
        );
        assert.ok(!matches.data.companies.some((v) => v.id === c.id));
        assert.equal(
          (
            await register(api, "Archived", {
              referralLinkCode: link,
              referralCompany: { kind: "claim", companyId: c.id },
            })
          ).status,
          404,
        );
      },
    );
  } finally {
    await db.query(
      "DELETE FROM company_referrals WHERE company_id=ANY($1::uuid[]) OR accepted_user_id=ANY($2::uuid[])",
      [companies, users],
    );
    await db.query("DELETE FROM companies WHERE id=ANY($1::uuid[])", [
      companies,
    ]);
    await db.query("DELETE FROM users WHERE id=ANY($1::uuid[])", [users]);
    await db.end();
  }
});
