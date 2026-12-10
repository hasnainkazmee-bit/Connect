import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";

const url = new URL(process.env.DATABASE_URL || "postgres://invalid");
assert.ok(
  ["localhost", "127.0.0.1"].includes(url.hostname) &&
    url.pathname.endsWith("_test"),
  "Isolated local test database required",
);
const db = new pg.Pool({ connectionString: url.href });
const { resolvePublicPage } = await import("../apps/api/dist/colabb-seo.js");
const { pool } = await import("../apps/api/dist/db.js");

test("public Network HTML and share metadata never include private, removed, demo or archived content", async () => {
  const company = randomUUID(),
    user = randomUUID(),
    publicCommunity = randomUUID(),
    privateCommunity = randomUUID();
  const publicPost = randomUUID(),
    privatePost = randomUUID(),
    removedPost = randomUUID(),
    demoPost = randomUUID();
  const publicRfp = randomUUID(),
    privateRfp = randomUUID(),
    draftRfp = randomUUID();
  const origin = "https://colabb.example.test";
  try {
    await db.query(
      "INSERT INTO companies(id,slug,name,listing_status) VALUES($1,$2,'Public access solar','managed')",
      [company, `public-${company}`],
    );
    await db.query(
      "INSERT INTO users(id,email,name,password_hash) VALUES($1,$2,'Public access owner','not-a-login')",
      [user, `${user}@example.test`],
    );
    for (const [id, visibility, name] of [
      [publicCommunity, "public", "Public equipment discussions"],
      [privateCommunity, "private", "PRIVATE COMMUNITY CANARY"],
    ])
      await db.query(
        "INSERT INTO network_communities(id,owner_company_id,created_by,name,description,visibility,join_policy) VALUES($1,$2,$3,$4,'Community description',$5,'approval')",
        [id, company, user, name, visibility],
      );
    for (const [id, communityId, body, status, demo] of [
      [
        publicPost,
        publicCommunity,
        'Public solar project <script>alert("unsafe")</script>',
        "published",
        false,
      ],
      [
        privatePost,
        privateCommunity,
        "PRIVATE POST CANARY",
        "published",
        false,
      ],
      [removedPost, null, "REMOVED POST CANARY", "removed", false],
      [demoPost, null, "DEMO POST CANARY", "published", true],
    ])
      await db.query(
        "INSERT INTO network_posts(id,client_id,request_hash,author_id,company_id,community_id,kind,body,status,is_demo) VALUES($1,$1,'public-page-test',$2,$3,$4,'post',$5,$6,$7)",
        [id, user, company, communityId, body, status, demo],
      );
    for (const [id, visibility, status, title] of [
      [publicRfp, "public", "open", "Public construction RFP"],
      [privateRfp, "invite_only", "open", "PRIVATE RFP CANARY"],
      [draftRfp, "public", "draft", "DRAFT RFP CANARY"],
    ])
      await db.query(
        "INSERT INTO rfps(id,company_id,created_by,updated_by,visibility,status,is_demo,brief) VALUES($1,$2,$3,$3,$4,$5,false,$6)",
        [
          id,
          company,
          user,
          visibility,
          status,
          {
            title,
            description: "Build a solar project",
            site: "Cleveland, OH",
            scope: ["Construction"],
            deadline: "2099-01-01",
          },
        ],
      );
    const read = (path) => resolvePublicPage(path, origin);
    const postPath = `/public-${company}/posts/${publicPost}`;
    const legacy = await read(`/network/posts/${publicPost}`);
    assert.equal(legacy.status, 301);
    assert.equal(legacy.redirect, postPath);
    const publicPage = await read(postPath);
    assert.match(publicPage.metadata.robots, /^index,/);
    assert.equal(
      publicPage.metadata.canonical,
      origin + postPath,
    );
    assert.match(publicPage.content, /Public solar project &lt;script&gt;/);
    assert.doesNotMatch(publicPage.content, /<script>alert/);
    assert.match(
      (await read(`/network/communities/${publicCommunity}`)).content,
      /Public solar project/,
    );
    assert.match(
      (await read(`/network/rfps/${publicRfp}`)).content,
      /Public construction RFP/,
    );
    for (const path of [
      "/network",
      "/network/communities",
      "/network/rfps",
      `/network/posts/${privatePost}`,
      `/network/posts/${removedPost}`,
      `/network/posts/${demoPost}`,
      `/network/communities/${privateCommunity}`,
      `/network/rfps/${privateRfp}`,
      `/network/rfps/${draftRfp}`,
    ]) {
      const resolved = await read(path);
      assert.doesNotMatch(
        JSON.stringify(resolved),
        /PRIVATE (COMMUNITY|POST|RFP) CANARY|REMOVED POST CANARY|DEMO POST CANARY|DRAFT RFP CANARY/,
      );
      if (path.split("/").length > 3)
        assert.equal(resolved.metadata.robots, "noindex,follow");
    }
    await db.query(
      "UPDATE network_communities SET visibility='private' WHERE id=$1",
      [publicCommunity],
    );
    assert.equal(
      (await read(`/network/posts/${publicPost}`)).metadata.robots,
      "noindex,follow",
    );
    await db.query(
      "UPDATE companies SET profile_archived_at=now() WHERE id=$1",
      [company],
    );
    assert.doesNotMatch(
      (await read(`/network/rfps/${publicRfp}`)).content,
      /Public construction RFP/,
    );
    assert.equal(
      (await read(`/network/companies/${company}`)).metadata.robots,
      "noindex,follow",
    );
  } finally {
    await db.query("DELETE FROM rfps WHERE company_id=$1", [company]);
    await db.query("DELETE FROM network_posts WHERE company_id=$1", [company]);
    await db.query(
      "DELETE FROM network_communities WHERE owner_company_id=$1",
      [company],
    );
    await db.query("DELETE FROM companies WHERE id=$1", [company]);
    await db.query("DELETE FROM users WHERE id=$1", [user]);
    await db.end();
    await pool.end();
  }
});
