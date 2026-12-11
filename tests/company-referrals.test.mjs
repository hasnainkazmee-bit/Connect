import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID, createHash, createDecipheriv } from "node:crypto";
import pg from "pg";
const base = process.env.API_TEST_URL;
const dbUrl = new URL(process.env.DATABASE_URL);
assert.match(dbUrl.pathname, /_test$/);
assert.ok(["localhost", "127.0.0.1"].includes(dbUrl.hostname));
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
    const c = r.headers
      .getSetCookie()
      .find((c) => c.startsWith("connect_session="));
    if (c) cookie = c.split(";")[0];
    return { status: r.status, data: await r.json(), headers: r.headers };
  };
}
function decrypt(value) {
  const data = Buffer.from(value, "base64");
  const cipher = createDecipheriv(
    "aes-256-gcm",
    createHash("sha256").update(process.env.AUTH_TOKEN_SECRET).digest(),
    data.subarray(0, 12),
  );
  cipher.setAuthTag(data.subarray(12, 28));
  return JSON.parse(
    Buffer.concat([
      cipher.update(data.subarray(28)),
      cipher.final(),
    ]).toString(),
  );
}
const password = "Colabb referral isolated test 2026!";

test("company referrals stay separate from team invitations and unlock rewards once", async (t) => {
  const db = new pg.Pool({ connectionString: dbUrl.href });
  const tag = randomUUID().slice(0, 8);
  const users = [],
    companies = [];
  const owner = client(),
    member = client(),
    outsider = client(),
    guest = client();
  async function register(api, name, company = false) {
    const r = await api("/auth/register", {
      name,
      email: `${name.toLowerCase()}@${tag}.example.test`,
      password,
      ...(company ? { companyName: name + " Network " + tag } : {}),
    });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    users.push(r.data.user.id);
    if (r.data.activeCompanyId) companies.push(r.data.activeCompanyId);
    await db.query(
      "UPDATE users SET email_verified_at=now(),onboarding_completed_at=now() WHERE id=$1",
      [r.data.user.id],
    );
    return r.data;
  }
  async function invite(sender, email, firstName = "Alex") {
    const r = await sender("/referrals", { firstName, email });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    const mail = (
      await db.query(
        "SELECT * FROM email_outbox WHERE referral_id=$1 ORDER BY created_at DESC LIMIT 1",
        [r.data.id],
      )
    ).rows[0];
    assert.ok(mail.payload_encrypted);
    const payload = decrypt(mail.payload_encrypted);
    const url = payload.text.match(
      /https?:\/\/[^\s]+\/welcome\/[a-f0-9]{64}/,
    )[0];
    return { id: r.data.id, token: url.split("/").at(-1), payload, mail };
  }
  async function signup(invitation, api = client()) {
    const r = await api(`/referrals/invitation/${invitation.token}/register`, {
      name: "Invited Business Owner",
      password,
    });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    users.push(r.data.user.id);
    assert.equal(r.data.activeCompanyId, null);
    assert.equal(r.data.companies.length, 0);
    assert.ok(r.data.user.email_verified_at);
    assert.equal(
      (
        await db.query("SELECT count(*) FROM memberships WHERE user_id=$1", [
          r.data.user.id,
        ])
      ).rows[0].count,
      "0",
    );
    return { api, user: r.data.user };
  }
  async function onboard(api, index, domain) {
    const name = `Referral Company ${index} ${tag}`;
    const r = await api("/onboarding/company", {
      name,
      type: "Installer",
      location: "Cleveland, OH",
      services: ["Solar installation"],
      serviceAreas: ["Ohio"],
      tagline: "Solar installations for homes and businesses.",
    });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    const id = r.data.activeCompanyId;
    companies.push(id);
    const p = await api(
      "/companies/current",
      {
        name,
        type: "Installer",
        location: "Cleveland, OH",
        services: ["Solar installation"],
        service_areas: ["Ohio"],
        tagline: "Solar installations for homes and businesses.",
        description:
          "An independent solar business serving homes and businesses in Ohio.",
        website: `https://${domain}`,
      },
      "PATCH",
    );
    assert.equal(p.status, 200, JSON.stringify(p.data));
    assert.equal(
      (await api("/onboarding/complete", { followIds: [] })).status,
      200,
    );
    return id;
  }
  try {
    const O = await register(owner, "Owner", true);
    const M = await register(member, "Member");
    const X = await register(outsider, "Outsider", true);
    await db.query(
      "INSERT INTO memberships(user_id,company_id,role) VALUES($1,$2,'member')",
      [M.user.id, O.activeCompanyId],
    );
    await member("/session/company", { companyId: O.activeCompanyId });
    await t.test(
      "company authorization and separate invitation route",
      async () => {
        assert.equal((await guest("/referrals")).status, 401);
        assert.equal(
          (
            await owner("/referrals", {
              firstName: "Owner",
              email: O.user.email,
            })
          ).status,
          400,
        );
        assert.equal((await owner("/team/invites")).status, 200);
      },
    );
    let first;
    await t.test(
      "a teammate sends a personalized encrypted email, with no team access",
      async () => {
        first = await invite(
          member,
          `alex@new1-${tag}.example.test`,
          "Alex <Test>",
        );
        assert.match(first.payload.html, /Alex &lt;Test&gt;/);
        assert.match(first.payload.html, /Member from Owner/);
        assert.match(first.mail.subject, /Member from Owner/);
        assert.match(first.payload.senderName, /Member from Owner.*via Colabb/);
        assert.match(first.payload.html, /own company page and team/);
        assert.match(first.payload.text, /not to join Owner/);
        assert.ok(!first.mail.payload_encrypted.includes(first.token));
        assert.equal(
          (
            await owner("/referrals", {
              firstName: "Alex",
              email: `alex@new1-${tag}.example.test`,
            })
          ).status,
          409,
        );
        assert.equal(
          (await outsider(`/referrals/${first.id}/resend`, {})).status,
          404,
        );
        const preview = await guest("/referrals/preview/" + first.token);
        assert.equal(preview.status, 200);
        assert.equal(preview.data.inviter_name, "Member");
        assert.match(preview.headers.get("x-robots-tag"), /noindex/);
        assert.match(preview.headers.get("cache-control"), /no-store/);
        const { api, user } = await signup(first);
        assert.equal(
          (await outsider(`/referrals/invitation/${first.token}/accept`, {}))
            .status,
          403,
        );
        const id = await onboard(api, 1, `new1-${tag}.example.test`);
        assert.equal(
          (
            await db.query(
              "SELECT count(*) FROM memberships WHERE company_id=$1 AND user_id=$2",
              [O.activeCompanyId, user.id],
            )
          ).rows[0].count,
          "0",
        );
        const d = (await owner("/referrals")).data;
        assert.equal(d.referral_count, 1);
        assert.equal(d.items[0].joined_company_id, id);
        assert.equal(d.items[0].status, "onboarded");
        assert.equal(d.items[0].invited_by_name, "Member");
        assert.equal(
          (await api("/onboarding/complete", { followIds: [] })).status,
          200,
        );
        assert.equal((await owner("/referrals")).data.referral_count, 1);
      },
    );
    await t.test(
      "three unique companies unlock a blue tick and thirty days, shared by the team",
      async () => {
        for (let i = 2; i <= 3; i++) {
          const { api } = await signup(
            await invite(owner, `alex@new${i}-${tag}.example.test`),
          );
          await onboard(api, i, `new${i}-${tag}.example.test`);
        }
        const d = (await member("/referrals")).data;
        assert.equal(d.referral_count, 3);
        assert.equal(d.referral_tier, "verified");
        assert.ok(
          new Date(d.referral_visibility_until) - Date.now() > 29 * 86400000,
        );
        const award = (
          await db.query(
            "SELECT * FROM company_referral_awards WHERE company_id=$1",
            [O.activeCompanyId],
          )
        ).rows;
        assert.equal(award.length, 1);
        assert.equal(
          (
            await db.query(
              "SELECT count(*) FROM email_outbox WHERE recipient=$1 AND subject LIKE '%earned Community verified%'",
              [O.user.email],
            )
          ).rows[0].count,
          "1",
        );
      },
    );
    await t.test(
      "ten companies unlock Platinum once without resetting previous milestones",
      async () => {
        const original = (await owner("/referrals")).data
          .referral_visibility_until;
        for (let i = 4; i <= 10; i++) {
          const { api } = await signup(
            await invite(
              i % 2 ? owner : member,
              `alex@new${i}-${tag}.example.test`,
            ),
          );
          await onboard(api, i, `new${i}-${tag}.example.test`);
        }
        const d = (await owner("/referrals")).data;
        assert.equal(d.referral_count, 10);
        assert.equal(d.referral_tier, "platinum");
        assert.ok(
          new Date(d.referral_visibility_until) - Date.now() > 89 * 86400000,
        );
        assert.equal(d.awards.length, 2);
        assert.equal(
          d.awards.find((a) => a.tier === "verified").visibility_until,
          original,
        );
        assert.equal(
          (
            await db.query(
              "SELECT count(*) FROM email_outbox WHERE recipient=$1 AND subject LIKE '%earned Platinum Company%'",
              [O.user.email],
            )
          ).rows[0].count,
          "1",
        );
        const again = (await member("/referrals")).data;
        assert.equal(
          again.referral_visibility_until,
          d.referral_visibility_until,
        );
      },
    );
    await t.test(
      "duplicate businesses and mismatched email domains never earn credit",
      async () => {
        const duplicate = await signup(
          await invite(member, `other@new1-${tag}.example.test`),
        );
        await onboard(duplicate.api, "duplicate", `new1-${tag}.example.test`);
        assert.equal((await owner("/referrals")).data.referral_count, 10);
        assert.match(
          (await duplicate.api("/referrals/status")).data.referral
            .progress_reason,
          /already/,
        );
        const mismatch = await signup(
          await invite(owner, `alex@wrong-${tag}.example.test`),
        );
        await onboard(
          mismatch.api,
          "mismatch",
          `different-${tag}.example.test`,
        );
        assert.equal((await owner("/referrals")).data.referral_count, 10);
        assert.match(
          (await mismatch.api("/referrals/status")).data.referral
            .progress_reason,
          /work email/,
        );
      },
    );
    await t.test(
      "withdrawn, declined and expired links cannot register or be resent prematurely",
      async () => {
        const withdrawn = await invite(member, `withdrawn@${tag}.example.test`);
        assert.equal(
          (await member(`/referrals/${withdrawn.id}/resend`, {})).status,
          429,
        );
        assert.equal(
          (await member(`/referrals/${withdrawn.id}/withdraw`, {})).status,
          200,
        );
        assert.equal(
          (await guest("/referrals/preview/" + withdrawn.token)).status,
          404,
        );
        const declined = await invite(owner, `declined@${tag}.example.test`);
        assert.equal(
          (await guest(`/referrals/invitation/${declined.token}/decline`, {}))
            .status,
          200,
        );
        assert.equal(
          (await owner(`/referrals/${declined.id}/resend`, {})).status,
          409,
        );
        assert.equal(
          (
            await outsider("/referrals", {
              email: `declined@${tag}.example.test`,
              firstName: "Declined",
            })
          ).status,
          409,
        );
        const expired = await invite(member, `expired@${tag}.example.test`);
        await db.query(
          "UPDATE company_referrals SET expires_at=now()-interval '1 hour' WHERE id=$1",
          [expired.id],
        );
        assert.equal(
          (
            await guest(`/referrals/invitation/${expired.token}/register`, {
              name: "Expired User",
              password,
            })
          ).status,
          404,
        );
      },
    );
    await t.test(
      "existing companies cannot claim new-company referral credit",
      async () => {
        const invitation = await invite(member, X.user.email);
        assert.equal(
          (
            await outsider(
              `/referrals/invitation/${invitation.token}/accept`,
              {},
            )
          ).status,
          409,
        );
        const d = (await owner("/referrals")).data;
        assert.equal(d.referral_count, 10);
        assert.equal((await outsider("/referrals")).data.referral_count, 0);
      },
    );
    await t.test(
      "personal share links require email verification, preserve first attribution and count company-wide",
      async () => {
        const link = (await member("/referrals/share-link", {})).data;
        assert.match(link.url, /\/join-colabb\/[^/]+\/[a-f0-9]{24}$/);
        assert.equal(link.inviter_name, "Member");
        assert.equal(
          (await member("/referrals/share-link", {})).data.url,
          link.url,
        );
        const code = link.url.split("/").at(-1);
        const publicPage = await guest("/referral-links/" + code);
        assert.equal(publicPage.status, 200);
        assert.equal(publicPage.data.inviter_name, "Member");
        assert.equal(publicPage.data.email, undefined);
        assert.equal(
          (await owner(`/referral-links/${code}/accept`, {})).status,
          409,
        );
        const fresh = client();
        const email = `shared@shared-${tag}.example.test`;
        const registered = await fresh("/auth/register", {
          name: "Sam Shared",
          email,
          password,
          referralLinkCode: code,
        });
        assert.equal(registered.status, 201, JSON.stringify(registered.data));
        const user = registered.data.user;
        users.push(user.id);
        assert.equal(user.email_verified_at, null);
        assert.equal(registered.data.companies.length, 0);
        assert.ok(registered.data.challengeId);
        assert.equal((await owner("/referrals")).data.referral_count, 10);
        const mail = (
          await db.query(
            "SELECT * FROM email_outbox WHERE recipient=$1 AND payload_encrypted IS NOT NULL ORDER BY created_at DESC LIMIT 1",
            [email],
          )
        ).rows[0];
        assert.equal(
          mail.referral_id,
          null,
          "Public links send verification, not an addressed invitation",
        );
        const verification = decrypt(mail.payload_encrypted).text.match(
          /\b[0-9]{6}\b/,
        )[0];
        assert.equal(
          (
            await fresh("/auth/verification/confirm", {
              challengeId: registered.data.challengeId,
              code: verification,
            })
          ).status,
          200,
        );
        const otherCode = (await outsider("/referrals/share-link", {})).data.url
          .split("/")
          .at(-1);
        assert.equal(
          (await fresh(`/referral-links/${otherCode}/accept`, {})).status,
          409,
        );
        assert.equal(
          (await fresh(`/referral-links/${code}/accept`, {})).status,
          200,
        );
        await onboard(fresh, "shared", `shared-${tag}.example.test`);
        const dashboard = (await member("/referrals")).data;
        assert.equal(dashboard.referral_count, 11);
        assert.equal(dashboard.items[0].source, "link");
        assert.equal(dashboard.items[0].invited_by_name, "Member");
        assert.equal(dashboard.items[0].status, "onboarded");
        assert.ok(dashboard.contribution.onboarded > 0);
        assert.deepEqual(dashboard.insights, {
          recommendation_views: 0,
          recommendation_viewers: 0,
          new_followers: 0,
        });
        // Recorded card views are distinct from unique viewers and current follows.
        await db.query(
          "INSERT INTO network_recommendation_events(user_id,id,company_id,kind,company_ids) VALUES($1,gen_random_uuid(),$2,'card_view',ARRAY[$3::uuid]),($1,gen_random_uuid(),$2,'card_view',ARRAY[$3::uuid])",
          [X.user.id, X.activeCompanyId, O.activeCompanyId],
        );
        await db.query(
          "INSERT INTO network_follows(user_id,company_id,followed_company_id) VALUES($1,$2,$3)",
          [X.user.id, X.activeCompanyId, O.activeCompanyId],
        );
        assert.deepEqual((await owner("/referrals")).data.insights, {
          recommendation_views: 2,
          recommendation_viewers: 1,
          new_followers: 1,
        });
        assert.equal(
          (await outsider("/referrals")).data.insights,
          null,
          "Analytics belong to the rewarded company",
        );
        await db.query(
          "UPDATE company_referral_awards SET visibility_until=now()-interval '1 day' WHERE company_id=$1",
          [O.activeCompanyId],
        );
        assert.equal(
          (await owner("/referrals")).data.referral_tier,
          "platinum",
          "Expiry does not remove the badge",
        );
        await db.query(
          "DELETE FROM memberships WHERE user_id=$1 AND company_id=$2",
          [M.user.id, O.activeCompanyId],
        );
        assert.equal(
          (await guest("/referral-links/" + code)).status,
          404,
          "A departing teammate cannot keep referring for that company",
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
