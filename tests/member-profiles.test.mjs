import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID, randomBytes, createHash } from "node:crypto";
import pg from "pg";
import sharp from "sharp";
import { readFile } from "node:fs/promises";

if (
  !new URL(process.env.DATABASE_URL).pathname.endsWith("_test") ||
  !["localhost", "127.0.0.1"].includes(
    new URL(process.env.API_TEST_URL).hostname,
  )
)
  throw Error("Isolated test database and local API required");
const db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const base = process.env.API_TEST_URL;
test("public-default migration changes untouched profiles and preserves saved Only me settings", async () => {
  const client = await db.connect();
  const untouched = randomUUID(),
    privateUser = randomUUID(),
    team = randomUUID();
  try {
    await client.query("BEGIN");
    await client.query(
      "INSERT INTO users(id,email,name,password_hash) VALUES($1::uuid,$1::text||'@migration.test','Untouched','none'),($2::uuid,$2::text||'@migration.test','Private','none')",
      [untouched, privateUser],
    );
    await client.query(
      "INSERT INTO companies(id,slug,name) VALUES($1::uuid,$1::text,'Migration team')",
      [team],
    );
    await client.query(
      "INSERT INTO memberships(user_id,company_id,role,profile_public) VALUES($1,$3,'member',false),($2,$3,'member',false)",
      [untouched, privateUser, team],
    );
    await client.query(
      "INSERT INTO member_profiles(user_id,profile_public,photo_public,bio_public,linkedin_public,version) VALUES($1,false,false,false,false,1),($2,false,false,false,false,2)",
      [untouched, privateUser],
    );
    await client.query(
      await readFile(
        "apps/api/migrations/058_public_team_defaults.sql",
        "utf8",
      ),
    );
    const { rows } = await client.query(
      "SELECT p.*,m.profile_public AS membership_public FROM member_profiles p JOIN memberships m ON m.user_id=p.user_id WHERE p.user_id=ANY($1::uuid[])",
      [[untouched, privateUser]],
    );
    for (const row of rows)
      for (const field of [
        "profile_public",
        "photo_public",
        "bio_public",
        "linkedin_public",
        "membership_public",
      ])
        assert.equal(row[field], row.user_id === untouched, field);
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
});
const user = randomUUID(),
  other = randomUUID(),
  unverified = randomUUID(),
  company = randomUUID(),
  second = randomUUID();
const token = randomBytes(32).toString("hex"),
  outsiderToken = randomBytes(32).toString("hex"),
  unverifiedToken = randomBytes(32).toString("hex");
const headers = (value) => ({ cookie: `connect_session=${value}` });
async function request(path, body, tokenValue = token) {
  const response = await fetch(base + "/api" + path, {
    method: body ? "PUT" : "GET",
    headers: {
      ...headers(tokenValue),
      ...(body instanceof FormData
        ? {}
        : { "Content-Type": "application/json" }),
    },
    body:
      body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
  });
  return {
    status: response.status,
    headers: response.headers,
    data: await response.json(),
  };
}
let current;
function data(overrides = {}) {
  return {
    bio: current.bio,
    linkedin_url: current.linkedin_url,
    profile_public: current.profile_public,
    photo_public: current.photo_public,
    bio_public: current.bio_public,
    linkedin_public: current.linkedin_public,
    version: current.version,
    companies: current.companies.map(
      ({ company_id, title, profile_public }) => ({
        company_id,
        title,
        profile_public,
      }),
    ),
    ...overrides,
  };
}
async function save(overrides = {}) {
  const result = await request("/account/profile", data(overrides));
  assert.equal(result.status, 200, JSON.stringify(result.data));
  current = result.data.profile;
  return result;
}
test("personal profiles enforce ownership, field privacy and revocable image access", async (t) => {
  try {
    for (const [id, name, verified] of [
      [user, "Profile Member", true],
      [other, "Company Admin", true],
      [unverified, "Unverified Member", false],
    ]) {
      await db.query(
        "INSERT INTO users(id,email,name,password_hash,email_verified_at,onboarding_completed_at) VALUES($1,$2,$3,'not-a-login',$4,now())",
        [id, `${id}@profiles.test`, name, verified ? new Date() : null],
      );
    }
    for (const id of [company, second])
      await db.query(
        "INSERT INTO companies(id,slug,username,name,listing_status) VALUES($1,$2,$2,$3,'managed')",
        [id, "profile-" + id.slice(0, 8), "Profile Company " + id.slice(0, 4)],
      );
    await db.query(
      "INSERT INTO memberships(user_id,company_id,role,title) VALUES($1,$3,'member','Installer'),($1,$4,'member','Advisor'),($2,$3,'admin','Administrator')",
      [user, other, company, second],
    );
    for (const [id, tok] of [
      [user, token],
      [other, outsiderToken],
      [unverified, unverifiedToken],
    ])
      await db.query(
        "INSERT INTO sessions(token_hash,user_id,company_id,expires_at) VALUES($1,$2,$3,now()+interval '1 hour')",
        [
          createHash("sha256").update(tok).digest("hex"),
          id,
          id === unverified ? null : company,
        ],
      );
    await t.test(
      "untouched profiles and team affiliations start public without company admin access",
      async () => {
        assert.equal(
          (await request("/account/profile", undefined, "")).status,
          401,
        );
        const own = await request("/account/profile");
        assert.equal(own.status, 200);
        current = own.data.profile;
        assert.equal(current.profile_public, true);
        assert.equal(current.photo_public, true);
        assert.ok(current.companies.every((c) => c.profile_public));
        const roster = (await request(`/companies/${company}`, undefined, ""))
          .data.team;
        assert.deepEqual(roster.map((p) => p.id).sort(), [user, other].sort());
        assert.ok(
          roster.every(
            (p) => p.profile_url && !("email" in p) && !("role" in p),
          ),
        );
        assert.equal(
          (await request(`/people/${user}`, undefined, "")).status,
          200,
        );
        assert.equal(
          (await request("/account/profile", data(), unverifiedToken)).status,
          403,
        );
      },
    );
    await t.test(
      "bio, job title and LinkedIn are saved privately without changing permissions",
      async () => {
        await db.query(
          "INSERT INTO member_profiles(user_id,profile_public,version) VALUES($1,false,2)",
          [other],
        );
        await save({
          profile_public: false,
          photo_public: false,
          bio_public: false,
          linkedin_public: false,
          bio: "Private biography with solar experience.",
          linkedin_url: "linkedin.com/in/profile-member?trk=test",
          companies: current.companies.map((c) => ({
            company_id: c.company_id,
            title: c.company_id === company ? "Project manager" : c.title,
            profile_public: false,
          })),
        });
        assert.equal(
          current.linkedin_url,
          "https://www.linkedin.com/in/profile-member",
        );
        await save({
          linkedin_url: "https://pk.linkedin.com/in/profile-member/",
        });
        assert.equal(
          current.linkedin_url,
          "https://www.linkedin.com/in/profile-member",
        );
        assert.equal(
          (
            await db.query(
              "SELECT role FROM memberships WHERE user_id=$1 AND company_id=$2",
              [user, company],
            )
          ).rows[0].role,
          "member",
        );
        assert.equal(
          (await request(`/people/${user}`, undefined, outsiderToken)).status,
          404,
        );
        const identity = (
          await db.query("SELECT member_public_identity($1,$2) AS value", [
            user,
            company,
          ])
        ).rows[0].value;
        assert.deepEqual(Object.keys(identity).sort(), ["id", "name"]);
      },
    );
    await t.test(
      "photo uploads are decoded, resized and remain owner-only until shared",
      async () => {
        const form = new FormData();
        form.set("profile", JSON.stringify(data({ photo_action: "replace" })));
        form.set(
          "file",
          new Blob(
            [
              await sharp({
                create: {
                  width: 800,
                  height: 600,
                  channels: 3,
                  background: "#ff6b00",
                },
              })
                .jpeg()
                .toBuffer(),
            ],
            { type: "image/jpeg" },
          ),
          "portrait.jpg",
        );
        const result = await request("/account/profile", form);
        assert.equal(result.status, 200, JSON.stringify(result.data));
        current = result.data.profile;
        assert.ok(current.photo_url.startsWith("/api/member-photos/"));
        const photo = await fetch(base + current.photo_url, {
          headers: headers(token),
        });
        assert.equal(photo.status, 200);
        assert.match(photo.headers.get("cache-control"), /no-store/);
        const info = await sharp(
          Buffer.from(await photo.arrayBuffer()),
        ).metadata();
        assert.equal(info.width, 512);
        assert.equal(info.height, 512);
        assert.equal(info.format, "webp");
        assert.equal(info.exif, undefined);
        assert.equal((await fetch(base + current.photo_url)).status, 404);
        assert.equal(
          (
            await fetch(base + current.photo_url, {
              headers: headers(outsiderToken),
            })
          ).status,
          404,
        );
        const session = await request("/session");
        assert.equal(session.data.user.avatar_url, current.photo_url);
      },
    );
    await t.test(
      "publishing exposes only the selected fields and memberships",
      async () => {
        await save({
          profile_public: true,
          bio_public: true,
          companies: current.companies.map((c) => ({
            company_id: c.company_id,
            title: c.title,
            profile_public: c.company_id === company,
          })),
        });
        const publicView = await request(`/people/${user}`, undefined, "");
        assert.equal(publicView.status, 200);
        const p = publicView.data.profile;
        assert.equal(p.bio, current.bio);
        assert.equal(p.companies.length, 1);
        assert.equal(p.companies[0].title, "Project manager");
        for (const key of [
          "avatar_url",
          "linkedin_url",
          "email",
          "password_hash",
          "version",
          "photo_public",
        ])
          assert.ok(!(key in p), key);
        assert.ok(!JSON.stringify(p).includes(second));
        assert.ok(!("role" in p.companies[0]));
        const publicTeam = (
          await request(`/companies/${company}`, undefined, "")
        ).data.team;
        assert.deepEqual(publicTeam, [
          {
            id: user,
            name: "Profile Member",
            title: "Project manager",
            username: current.username,
            profile_url: `/people/${current.username}`,
          },
        ]);
        assert.deepEqual(
          (await request(`/companies/${second}`, undefined, "")).data.team,
          [],
        );
        // Team settings retain the whole roster; a public company page does not.
        assert.equal((await request("/team")).data.length, 2);
        const html = await (
          await fetch(base + `/people/${user}`, {
            headers: { cookie: "connect_web_ui=colabb" },
          })
        ).text();
        assert.ok(html.includes(current.bio));
        assert.ok(!html.includes(current.linkedin_url));
        assert.ok(!html.includes(current.photo_url));
        const identity = (
          await db.query("SELECT member_public_identity($1,$2) AS value", [
            user,
            company,
          ])
        ).rows[0].value;
        assert.equal(identity.title, "Project manager");
        assert.equal(identity.profile_url, `/people/${current.username}`);
        assert.equal((await request(identity.profile_url, undefined, "")).data.profile.id, user);
        assert.ok(!identity.avatar_url);
        assert.equal(
          (
            await db.query("SELECT member_public_identity($1,$2) AS value", [
              user,
              second,
            ])
          ).rows[0].value.title,
          undefined,
        );
      },
    );
    await t.test(
      "public image access is revoked immediately when its visibility changes",
      async () => {
        await save({ photo_public: true, linkedin_public: true });
        assert.equal((await fetch(base + current.photo_url)).status, 200);
        const publicView = (await request(`/people/${user}`, undefined, ""))
          .data.profile;
        assert.equal(publicView.avatar_url, current.photo_url);
        assert.equal(publicView.linkedin_url, current.linkedin_url);
        assert.equal(
          (await request(`/companies/${company}`, undefined, "")).data.team[0]
            .avatar_url,
          current.photo_url,
        );
        await save({ photo_public: false, bio_public: false });
        assert.equal((await fetch(base + current.photo_url)).status, 404);
        assert.ok(
          !(
            "avatar_url" in
            (await request(`/companies/${company}`, undefined, "")).data.team[0]
          ),
        );
        assert.equal(
          (await request(`/people/${user}`, undefined, "")).data.profile.bio,
          undefined,
        );
        assert.equal(
          (
            await db.query("SELECT member_public_identity($1,$2) AS value", [
              user,
              company,
            ])
          ).rows[0].value.avatar_url,
          undefined,
        );
      },
    );
    await t.test(
      "company administrators cannot overwrite another person’s profile or privacy",
      async () => {
        const result = await request(
          "/account/profile",
          { ...data(), user_id: user },
          outsiderToken,
        );
        assert.equal(result.status, 400);
        const before = current.bio;
        const attempted = await request(
          "/account/profile",
          data({
            bio: "overwritten",
            companies: [
              { company_id: second, title: "Owner", profile_public: true },
            ],
          }),
          outsiderToken,
        );
        assert.equal(attempted.status, 409);
        assert.equal(
          (await request("/account/profile")).data.profile.bio,
          before,
        );
        assert.equal(
          (
            await request(
              "/account/profile",
              data({
                companies: [
                  {
                    company_id: randomUUID(),
                    title: "Not my company",
                    profile_public: true,
                  },
                ],
              }),
            )
          ).status,
          409,
        );
        assert.equal(
          (await request("/account/profile", data({ role: "owner" }))).status,
          400,
        );
      },
    );
    await t.test(
      "invalid URLs, excessive bio and corrupt or executable images are rejected",
      async () => {
        for (const url of [
          "javascript:alert(1)",
          "https://linkedin.com.evil.test/in/user",
          "https://www.linkedin.com@evil.test/in/user",
          "https://www.linkedin.com/company/company",
          "https://www.linkedin.com:444/in/user",
          "https://www.linkedin.com/in/user/../../evil",
          "linkedin.com/in/" + "a".repeat(282),
        ])
          assert.equal(
            (await request("/account/profile", data({ linkedin_url: url })))
              .status,
            400,
            url,
          );
        assert.equal(
          (await request("/account/profile", data({ bio: "a".repeat(1501) })))
            .status,
          400,
        );
        for (const bytes of [
          Buffer.from('<svg onload="alert(1)"></svg>'),
          Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 1]),
        ]) {
          const form = new FormData();
          form.set(
            "profile",
            JSON.stringify(data({ photo_action: "replace" })),
          );
          form.set(
            "file",
            new Blob([bytes], { type: "image/png" }),
            "photo.png",
          );
          assert.equal((await request("/account/profile", form)).status, 400);
        }
        assert.equal(
          (await request("/account/profile", data({ photo_action: "replace" })))
            .status,
          400,
        );
      },
    );
    await t.test(
      "photo size errors are clear and preserve the current photo",
      async () => {
        const form = new FormData();
        form.set("profile", JSON.stringify(data({ photo_action: "replace" })));
        form.set(
          "file",
          new Blob([Buffer.alloc(10 * 1024 * 1024 + 1)], {
            type: "image/jpeg",
          }),
          "large.jpg",
        );
        const result = await request("/account/profile", form);
        assert.equal(result.status, 413);
        assert.match(result.data.error, /one.*profile photo.*10 MB/);
        assert.equal(
          (await request("/account/profile")).data.profile.photo_url,
          current.photo_url,
        );
      },
    );
    await t.test(
      "concurrent edits cannot silently undo newer privacy choices",
      async () => {
        const payload = data({ linkedin_public: false });
        const results = await Promise.all([
          request("/account/profile", payload),
          request("/account/profile", payload),
        ]);
        assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
        current = results.find((r) => r.status === 200).data.profile;
      },
    );
    await t.test(
      "leaving a company removes its public affiliation",
      async () => {
        await db.query(
          "DELETE FROM memberships WHERE user_id=$1 AND company_id=$2",
          [user, company],
        );
        const p = (await request(`/people/${user}`, undefined, "")).data
          .profile;
        assert.equal(p.companies.length, 0);
        assert.equal(
          (
            await db.query("SELECT member_public_identity($1,$2) AS value", [
              user,
              company,
            ])
          ).rows[0].value.title,
          undefined,
        );
        current = (await request("/account/profile")).data.profile;
      },
    );
    await t.test("only active handles resolve and changes are limited to once every 30 days", async () => {
      const original = current.username;
      assert.equal(current.username_change_available_at, null);
      const taken = (await request("/account/profile", undefined, outsiderToken)).data.profile.username;
      assert.match(original, /^[a-z][a-z0-9_]{2,29}$/);
      for (const [username, expected] of [["AdMiN", 400], ["not valid", 400], [taken, 409]]) {
        assert.equal((await request("/account/profile", data({ username }))).status, expected);
      }
      await save({ username: "Solar_" + user.slice(0, 8) });
      assert.equal(current.username, "solar_" + user.slice(0, 8));
      const allowed = current.username_change_available_at;
      assert.ok(Math.abs(Date.parse(allowed) - Date.now() - 30 * 86400000) < 60000);
      assert.equal((await request(`/people/${original}`, undefined, "")).status, 404);
      const tooSoon = await request("/account/profile", data({username: original}));
      assert.equal(tooSoon.status, 409);
      assert.match(tooSoon.data.error, /30 days/);
      await save({username: current.username.toUpperCase()});
      assert.equal(current.username_change_available_at, allowed);
      for (const handle of [current.username, user]) {
        const result = await request(`/people/${handle}`, undefined, "");
        assert.equal(result.data.profile.id, user);
        assert.equal(result.data.profile.username, current.username);
      }
      const peer = (await request("/account/profile", undefined, outsiderToken)).data.profile;
      const collision = await request("/account/profile", data({
        username: original,
        version: peer.version,
        companies: peer.companies.map(({ company_id, title, profile_public }) => ({ company_id, title, profile_public })),
      }), outsiderToken);
      assert.equal(collision.status, 409);
      assert.equal((await request("/account/profile", undefined, outsiderToken)).data.profile.username, taken);
      await db.query("UPDATE member_usernames SET chosen_at=now()-interval '719 hours' WHERE user_id=$1 AND active", [user]);
      assert.equal((await request("/account/profile", data({username:original}))).status,409);
      await db.query("UPDATE member_usernames SET chosen_at=now()-interval '720 hours' WHERE user_id=$1 AND active", [user]);
      const previous = current.username;
      await save({username: original});
      assert.equal(current.username, original);
      assert.equal((await request(`/people/${previous}`, undefined, "")).status, 404);
      assert.equal((await request("/account/profile", data({username:previous}))).status,409);
    });
    await t.test(
      "switching the whole profile off hides public HTML, identity links and images",
      async () => {
        await save({
          profile_public: false,
          photo_public: true,
          bio_public: true,
          linkedin_public: true,
        });
        assert.equal(
          (await request(`/people/${user}`, undefined, "")).status,
          404,
        );
        assert.equal((await request(`/people/${current.username}`, undefined, "")).status, 404);
        assert.equal((await fetch(base + current.photo_url)).status, 404);
        const response = await fetch(base + `/people/${user}`, {
            headers: { cookie: "connect_web_ui=colabb" },
          }),
          html = await response.text();
        assert.equal(response.status, 404);
        assert.ok(!html.includes(current.bio));
        assert.ok(!html.includes(current.linkedin_url));
        assert.ok(!html.includes(current.photo_url));
        assert.match(response.headers.get("x-robots-tag"), /noindex/);
        assert.deepEqual(
          Object.keys(
            (
              await db.query("SELECT member_public_identity($1,$2) AS value", [
                user,
                second,
              ])
            ).rows[0].value,
          ).sort(),
          ["id", "name"],
        );
      },
    );
    await t.test(
      "removing a photo revokes its URL and queues storage deletion",
      async () => {
        const photo = current.photo_url;
        await save({ photo_action: "remove" });
        assert.equal(current.photo_url, null);
        assert.equal(
          (await fetch(base + photo, { headers: headers(token) })).status,
          404,
        );
        assert.equal(
          (
            await db.query(
              "SELECT count(*)::int n FROM member_photos WHERE user_id=$1",
              [user],
            )
          ).rows[0].n,
          0,
        );
      },
    );
  } finally {
    await db.query("DELETE FROM companies WHERE id=ANY($1::uuid[])", [
      [company, second],
    ]);
    await db.query("DELETE FROM users WHERE id=ANY($1::uuid[])", [
      [user, other, unverified],
    ]);
    await db.end();
  }
});
