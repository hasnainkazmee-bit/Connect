import { test, expect } from "@playwright/test";
import { randomUUID, createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import pg from "pg";
const db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const user = randomUUID(),
  company = randomUUID(),
  community = randomUUID(),
  privateCommunity = randomUUID();
const publicJob = randomUUID(),
  privateJob = randomUUID();
const suffix = randomUUID().slice(0, 8),
  companyIds = [company],
  posts: string[] = [],
  files: string[] = [];
let publicPost = "",
  privatePost = "",
  removedPost = "",
  archivedPost = "",
  videoPost = "",
  imageFile = "";
const description =
  "Manufactures solar modules for commercial and utility projects. Published product information includes technology, origin and application details.";

test("public RSS preserves anonymous permissions and immediately removes withdrawn posts", async ({
  request,
  page,
  baseURL,
}) => {
  const response = await request.get("/network/feed.xml");
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("application/rss+xml");
  expect(response.headers()["cache-control"]).toBe("no-store");
  const xml = await response.text();
  expect(xml).toContain(`${baseURL}/public-seo-${suffix}-0/posts/${publicPost}`);
  const parsed = await page.evaluate((source) => {
    const doc = new DOMParser().parseFromString(source, "application/xml");
    return {
      errors: doc.querySelectorAll("parsererror").length,
      descriptions: [...doc.querySelectorAll("item description")].map(
        (n) => n.textContent,
      ),
    };
  }, xml);
  expect(parsed.errors).toBe(0);
  // Descriptions may be rendered as HTML by feed readers, so user text stays
  // escaped after XML parsing, including literal markup in a post.
  expect(
    parsed.descriptions.some((text) =>
      text?.includes("&lt;script&gt;untrusted content&lt;/script&gt;"),
    ),
  ).toBe(true);
  for (const canary of [
    "PRIVATE POST CANARY",
    "REMOVED POST CANARY",
    "DEMO POST CANARY",
    "ARCHIVED COMMUNITY CANARY",
    "EXACT ADDRESS PRIVATE CANARY",
  ])
    expect(xml).not.toContain(canary);
  await db.query(
    "UPDATE network_communities SET visibility='private' WHERE id=$1",
    [community],
  );
  try {
    const hidden = await (await request.get("/network/feed.xml")).text();
    expect(hidden).not.toContain(publicPost);
  } finally {
    await db.query(
      "UPDATE network_communities SET visibility='public' WHERE id=$1",
      [community],
    );
  }
});
const schema = (html: string) =>
  JSON.parse(
    html.match(
      /<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/,
    )![1],
  )["@graph"];
const insertPost = async (
  body: string,
  options: { community?: string; status?: string; demo?: boolean } = {},
) => {
  const id = randomUUID();
  posts.push(id);
  await db.query(
    `INSERT INTO network_posts(id,client_id,request_hash,author_id,company_id,community_id,kind,title,body,status,is_demo) VALUES($1,$1,'fixture',$2,$3,$4,'post','',$5,$6,$7)`,
    [
      id,
      user,
      company,
      options.community || null,
      body,
      options.status || "published",
      options.demo || false,
    ],
  );
  return id;
};
test.beforeAll(async ({ baseURL }) => {
  expect(["localhost", "127.0.0.1", "[::1]"]).toContain(
    new URL(baseURL!).hostname,
  );
  if (
    !process.env.DATABASE_URL ||
    !new URL(process.env.DATABASE_URL).pathname.endsWith("_test")
  )
    throw Error("Isolated test database required");
  await db.query(
    `INSERT INTO users(id,email,name,password_hash) VALUES($1,$2,'Public Contributor','not-a-login')`,
    [user, `public-seo-${suffix}@example.test`],
  );
  for (let i = 0; i < 3; i++) {
    const id = i ? randomUUID() : company;
    if (i) companyIds.push(id);
    await db.query(
      `INSERT INTO companies(id,slug,username,name,type,description,location,listing_status) VALUES($1,$2,$2,$3,'Manufacturer',$4,'Cleveland, OH',$5)`,
      [
        id,
        `public-seo-${suffix}-${i}`,
        `Manufacturer ${suffix} ${i}`,
        description,
        i ? "unclaimed" : "managed",
      ],
    );
    for (const category of ["solar-modules", "inverters", "battery-storage"])
      await db.query(
        `INSERT INTO company_product_lines(company_id,key,category,name,detail,origin_note,source_url,checked_at) VALUES($1,$2,$2,$3,'Sourced product family information for commercial applications.','Named family assembled in Ohio.','https://example.test/products','2026-01-10')`,
        [id, category, `Fixture ${category}`],
      );
  }
  for (const [id, visibility] of [
    [publicJob, "open"],
    [privateJob, "invite_only"],
  ])
    await db.query(
      `INSERT INTO jobs(id,hiring_company_id,author_id,title,description,trade,location,visibility,exact_address) VALUES($1,$2,$3,'Commercial solar installation','Install and commission a commercial rooftop solar system.','installation','Cleveland, OH',$4,'EXACT ADDRESS PRIVATE CANARY')`,
      [id, company, user, visibility],
    );
  await db.query(
    `INSERT INTO memberships(user_id,company_id,role) VALUES($1,$2,'owner')`,
    [user, company],
  );
  for (const [id, name, visibility] of [
    [community, "Public discussion", "public"],
    [privateCommunity, "PRIVATE COMMUNITY CANARY", "private"],
  ])
    await db.query(
      `INSERT INTO network_communities(id,owner_company_id,created_by,name,description,visibility,join_policy) VALUES($1,$2,$3,$4,'Community description about solar equipment and projects.',$5,'approval')`,
      [id, company, user, name, visibility],
    );
  publicPost = await insertPost(
    "A public project update with <script>untrusted content</script> and sourced solar information.",
    { community },
  );
  privatePost = await insertPost("PRIVATE POST CANARY", {
    community: privateCommunity,
  });
  removedPost = await insertPost("REMOVED POST CANARY", { status: "removed" });
  await insertPost("DEMO POST CANARY", { demo: true });
  const archivedCommunity = randomUUID();
  await db.query(
    `INSERT INTO network_communities(id,owner_company_id,created_by,name,visibility,join_policy,archived_at) VALUES($1,$2,$3,'Archived group','public','open',now())`,
    [archivedCommunity, company, user],
  );
  archivedPost = await insertPost("ARCHIVED COMMUNITY CANARY", {
    community: archivedCommunity,
  });
  for (let i = 0; i < 26; i++)
    await insertPost(`Public update ${i} for pagination.`);
  for (let i = 0; i < 25; i++) {
    const id = randomUUID();
    await db.query(
      `INSERT INTO network_comments(id,post_id,author_id,company_id,client_id,request_hash,body) VALUES($1,$2,$3,$4,$1,'fixture',$5)`,
      [id, publicPost, user, company, `Public comment ${i}`],
    );
  }
  await db.query(
    `INSERT INTO network_comments(post_id,author_id,company_id,client_id,request_hash,body,deleted_at) VALUES($1,$2,$3,$4,'fixture','DELETED COMMENT CANARY',now())`,
    [publicPost, user, company, randomUUID()],
  );
  imageFile = randomUUID();
  files.push(imageFile);
  const bytes = await sharp({
    create: { width: 160, height: 100, channels: 3, background: "#ff6a00" },
  })
    .png()
    .toBuffer();
  await fs.mkdir(path.join(process.env.UPLOAD_DIR!, "network"), {
    recursive: true,
  });
  await fs.writeFile(
    path.join(process.env.UPLOAD_DIR!, "network", imageFile),
    bytes,
  );
  await db.query(
    `INSERT INTO network_files(id,owner_user_id,company_id,original_name,storage_key,mime_type,size_bytes,content_sha256,width,height) VALUES($1::uuid,$2,$3,'public.png',$1::text,'image/png',$4,$5,160,100)`,
    [
      imageFile,
      user,
      company,
      bytes.length,
      createHash("sha256").update(bytes).digest("hex"),
    ],
  );
  await db.query(
    `INSERT INTO network_post_files(post_id,file_id,sort_order) VALUES($1,$2,0)`,
    [publicPost, imageFile],
  );
  videoPost = await insertPost("Video project walkthrough");
  const video = randomUUID();
  files.push(video);
  await db.query(
    `INSERT INTO network_files(id,owner_user_id,company_id,original_name,storage_key,mime_type,size_bytes,content_sha256,width,height) VALUES($1::uuid,$2,$3,'project.mp4',$1::text,'video/mp4',64,$4,160,90)`,
    [video, user, company, "a".repeat(64)],
  );
  await db.query(
    `INSERT INTO network_post_files(post_id,file_id,sort_order) VALUES($1,$2,0)`,
    [videoPost, video],
  );
});
test.afterAll(async () => {
  await db.query("DELETE FROM jobs WHERE id=ANY($1::uuid[])", [
    [publicJob, privateJob],
  ]);
  await db.query("DELETE FROM network_posts WHERE company_id=ANY($1::uuid[])", [
    companyIds,
  ]);
  await db.query(
    "DELETE FROM network_communities WHERE owner_company_id=ANY($1::uuid[])",
    [companyIds],
  );
  await db.query("DELETE FROM network_files WHERE company_id=ANY($1::uuid[])", [
    companyIds,
  ]);
  await db.query("DELETE FROM companies WHERE id=ANY($1::uuid[])", [
    companyIds,
  ]);
  await db.query("DELETE FROM users WHERE id=$1", [user]);
  for (const id of files)
    await fs.rm(path.join(process.env.UPLOAD_DIR!, "network", id), {
      force: true,
    });
  await db.end();
});
test("public discussion schema includes visible content, comments, authors, media and valid social previews", async ({
  request,
  baseURL,
}) => {
  const r = await request.get(`/public-seo-${suffix}-0/posts/${publicPost}`);
  expect(r.status()).toBe(200);
  const html = await r.text();
  const graph = schema(html),
    entity = graph.find((n: any) => n["@type"] === "WebPage").mainEntity;
  expect(entity["@type"]).toBe("DiscussionForumPosting");
  expect(entity.author.name).toContain("Manufacturer");
  expect(entity.author.url).toBe(`${baseURL}/public-seo-${suffix}-0`);
  expect(entity.commentCount).toBe(25);
  expect(entity.comment).toHaveLength(24);
  expect(entity.comment[0].author.name).toBe("Public Contributor");
  expect(entity.datePublished).toMatch(/T.*Z$/);
  expect(entity.image[0].contentUrl).toContain("width=1080");
  expect(entity.image[0].width).toBe(160);
  expect(html).toContain("Public comment 0");
  expect(html).not.toContain("DELETED COMMENT CANARY");
  expect(html).not.toContain("<script>untrusted");
  expect(html).toContain('property="og:type" content="article"');
  expect(html).toContain('property="og:image:width" content="160"');
  expect(graph.find((n: any) => n["@type"] === "WebSite").name).toBe("Colabb");
  const image = await request.get(entity.image[0].contentUrl);
  expect(image.status()).toBe(200);
  expect(image.headers()["content-type"]).toContain("image/webp");
  expect(image.headers()["x-robots-tag"]).toContain("index,follow");
  const original = await request.get(`/api/network-v2/files/${imageFile}`);
  expect(original.headers()["x-robots-tag"]).toContain("index,follow");
  // Revoking public visibility must also revoke access to cached media.
  await db.query(
    "UPDATE network_communities SET visibility='private' WHERE id=$1",
    [community],
  );
  try {
    const hidden = await request.get(entity.image[0].contentUrl, {
      headers: { "If-None-Match": image.headers().etag },
    });
    expect([403, 404]).toContain(hidden.status());
    expect(hidden.headers()["x-robots-tag"]).toContain("noindex");
  } finally {
    await db.query(
      "UPDATE network_communities SET visibility='public' WHERE id=$1",
      [community],
    );
  }
  const p2 = await (
    await request.get(`/public-seo-${suffix}-0/posts/${publicPost}/comments/page/2`)
  ).text();
  expect(p2).toContain("Public comment 24");
  expect(p2).toContain(
    `href="${baseURL}/public-seo-${suffix}-0/posts/${publicPost}/comments/page/2"`,
  );
  const video = schema(
    await (await request.get(`/public-seo-${suffix}-0/posts/${videoPost}`)).text(),
  ).find((n: any) => n["@type"] === "WebPage").mainEntity.video[0];
  expect(video["@type"]).toBe("VideoObject");
  expect(video.thumbnailUrl).toContain("poster=1&width=1080");
  expect(video.uploadDate).toMatch(/T.*Z$/);
});
test("sitemap and paginated public archives exclude private, removed, demo and archived content", async ({
  request,
  baseURL,
}) => {
  const xml = await (await request.get("/sitemap.xml")).text();
  expect(xml).toContain(`/public-seo-${suffix}-0/posts/${publicPost}</loc><lastmod>`);
  expect(xml).toContain(`/network/communities/${community}</loc>`);
  for (const id of [privatePost, removedPost, archivedPost, privateCommunity])
    expect(xml).not.toContain(id);
  for (const id of [privatePost, removedPost, archivedPost]) {
    const r = await request.get(`/public-seo-${suffix}-0/posts/${id}`);
    expect(r.status()).toBe(404);
    expect(await r.text()).not.toContain("CANARY");
    expect(r.headers()["x-robots-tag"]).toContain("noindex");
  }
  const feed = await (await request.get("/network/posts")).text();
  expect(feed).toContain('href="/network/posts/page/2"');
  expect(feed).not.toContain("CANARY");
  const page2 = await (await request.get("/network/posts/page/2")).text();
  expect(page2).toContain(publicPost);
  expect(page2).toContain(`href="${baseURL}/network/posts/page/2"`);
  expect((await request.get("/network/posts/page/9999")).status()).toBe(404);
  const tracking = await request.get("/network?utm_source=email");
  expect(tracking.headers()["x-robots-tag"]).toContain("index,follow");
  const filtered = await request.get("/network?q=anything");
  expect(filtered.headers()["x-robots-tag"]).toContain("noindex");
  expect(
    [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].every((m) => !/[?%]/.test(m[1])),
  ).toBe(true);
});
test("manufacturer pages use sourced product facts and truthful profile types", async ({
  request,
  page,
  baseURL,
}) => {
  for (const pathname of [
    "/providers/types",
    "/providers/types/manufacturers",
    "/providers/types/manufacturers/solar-panels",
    "/providers/types/manufacturers/batteries",
    "/providers/types/manufacturers/inverters",
  ]) {
    const r = await request.get(pathname);
    expect(r.status()).toBe(200);
    const html = await r.text();
    expect(html).toContain(`href="${baseURL}${pathname}"`);
    expect(r.headers()["x-robots-tag"]).toContain("index,follow");
    expect(html.toLowerCase()).toContain("manufacturer");
  }
  const profile = await (await request.get(`/public-seo-${suffix}-0`)).text();
  expect(profile).toContain("Manufactured products");
  expect(profile).toContain("Named family assembled in Ohio.");
  expect(schema(profile)[0]["@type"]).toBe("ProfilePage");
  const listing = await (await request.get(`/public-seo-${suffix}-1`)).text();
  expect(schema(listing)[0]["@type"]).toBe("WebPage");
  await page.goto("/providers/types/manufacturers/solar-panels");
  await expect(
    page.getByRole("heading", {
      name: "Solar panel manufacturers",
      exact: true,
    }),
  ).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.goto("/network/posts/page/2");
  await expect(
    page.getByRole("heading", {
      name: "Solar industry posts and discussions — page 2",
      exact: true,
    }),
  ).toBeVisible();
});

test("public contract briefs are discoverable without leaking addresses or invite-only jobs", async ({
  request,
  baseURL,
}) => {
  const res = await request.get(`/jobs/${publicJob}`);
  expect(res.status()).toBe(200);
  const html = await res.text();
  expect(html).toContain("Install and commission");
  expect(html).not.toContain("EXACT ADDRESS PRIVATE CANARY");
  expect(schema(html).some((n: any) => n["@type"] === "JobPosting")).toBe(
    false,
  );
  expect(schema(html)[0].mainEntity["@type"]).toBe("CreativeWork");
  expect((await request.get(`/jobs/${privateJob}`)).status()).toBe(404);
  const xml = await (await request.get("/sitemap.xml")).text();
  expect(xml).toContain(`${baseURL}/jobs/${publicJob}</loc>`);
  expect(xml).not.toContain(privateJob);
  await db.query("UPDATE jobs SET status='cancelled' WHERE id=$1", [publicJob]);
  expect((await request.get(`/jobs/${publicJob}`)).status()).toBe(404);
  expect(await (await request.get("/sitemap.xml")).text()).not.toContain(
    publicJob,
  );
});
