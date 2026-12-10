/** Read-only checks against public pages; no login, submission or private data. */
import assert from "node:assert/strict";
const origin = new URL(process.argv[2] || "https://colabb.sunhub.com").origin;
const get = async (path) => {
  const r = await fetch(new URL(path, origin), {
    signal: AbortSignal.timeout(30000),
  });
  assert.equal(r.status, 200, path);
  return r;
};
const xml = await (await get("/sitemap.xml")).text();
const urls = [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => new URL(m[1]));
assert(urls.length > 0);
assert.equal(new Set(urls.map((u) => u.href)).size, urls.length);
assert(
  urls.every(
    (u) =>
      u.origin === origin && !u.search && !u.hash && !u.pathname.includes("%"),
  ),
);
assert(
  urls.length <= 50000,
  "Split the sitemap before reaching the protocol limit",
);
for (const match of xml.matchAll(/<lastmod>(.*?)<\/lastmod>/g))
  assert(
    Number.isFinite(Date.parse(match[1])) &&
      Date.parse(match[1]) <= Date.now() + 300000,
    "lastmod must be a real content timestamp",
  );
const services = urls.filter((u) => u.pathname.startsWith("/services/"));
const isPostPath = (path) =>
  /^\/(?!network\/)[^/]+\/posts\/[0-9a-f-]{36}$/.test(path);
const posts = urls.filter((u) => isPostPath(u.pathname));
assert(
  !urls.some((u) => /^\/network\/posts\/[0-9a-f-]{36}$/.test(u.pathname)),
  "Sitemap must use company-scoped post URLs",
);
const communities = urls.filter((u) =>
  /^\/network\/communities\//.test(u.pathname),
);
const types = urls.filter((u) => u.pathname.startsWith("/providers/types/"));
const projects = urls.filter((u) => /^\/[^/]+\/projects\//.test(u.pathname));
const guides = urls.filter((u) => u.pathname.startsWith("/guides/"));
const aiIndex = await (await get("/llms.txt")).text();
assert(aiIndex.startsWith("# Colabb\n"));
assert(aiIndex.includes(origin + "/network/feed.xml"));
assert(!aiIndex.includes("connect.sunhubapp.com"));
for (const guide of guides) {
  const markdown = await get(guide.pathname + ".md");
  assert(markdown.headers.get("content-type")?.includes("text/markdown"));
  assert(markdown.headers.get("link")?.includes(`<${guide.href}>; rel="canonical"`));
  assert.equal(markdown.headers.get("x-robots-tag"), "noindex");
}
const feed = await get("/network/feed.xml");
assert.equal(feed.headers.get("cache-control"), "no-store");
const feedText = await feed.text();
assert(feedText.includes('<rss version="2.0"'));
const feedPosts = [...feedText.matchAll(/<guid isPermaLink="true">(.*?)<\/guid>/g)];
assert(feedPosts.length <= 50);
for (const [, link] of feedPosts) {
  const url = new URL(link);
  assert.equal(url.origin, origin);
  assert(isPostPath(url.pathname));
}
const profiles = urls.filter(
  (u) =>
    /^\/[a-z0-9-]+$/.test(u.pathname) &&
    ![
      "/hire",
      "/find-work",
      "/how-it-works",
      "/our-story",
      "/network",
      "/providers",
      "/jobs",
      "/services",
      "/help",
      "/claim",
      "/guides",
    ].includes(u.pathname),
);
const paths = [
  ...new Set([
    "/network",
    "/network/posts",
    "/network/communities",
    "/network/rfps",
    "/providers",
    "/providers/types",
    "/services",
    "/help/directory",
    "/claim",
    "/guides",
    ...urls
      .filter((u) => u.pathname.startsWith("/guides/"))
      .map((u) => u.pathname),
    ...projects.slice(0, 3).map((u) => u.pathname),
    ...profiles.slice(0, 2).map((u) => u.pathname),
    ...services.slice(0, 3).map((u) => u.pathname),
    ...posts.slice(0, 3).map((u) => u.pathname),
    ...communities.slice(0, 2).map((u) => u.pathname),
    ...types.map((u) => u.pathname),
  ]),
];
const graphs = [];
function validate(value) {
  if (!value || typeof value !== "object") return;
  if (["DiscussionForumPosting", "Comment"].includes(value["@type"])) {
    assert(value.author?.name, "Discussion author is required");
    assert(
      Number.isFinite(Date.parse(value.datePublished)),
      "Publish date is required",
    );
    assert(
      value.text || value.image?.length || value.video?.length,
      "Discussion content is required",
    );
  }
  if (value["@type"] === "VideoObject")
    for (const key of ["name", "thumbnailUrl", "uploadDate", "contentUrl"])
      assert(value[key], `Video ${key}`);
  if (value["@type"] === "ProfilePage")
    assert(value.mainEntity, "Profile main entity");
  if (value["@type"] === "Article") {
    assert(
      value.headline && value.articleBody && value.author?.["@id"],
      "Guide content and authorship",
    );
    assert(
      Number.isFinite(Date.parse(value.dateModified)),
      "Guide modification date",
    );
  }
  for (const child of Object.values(value))
    if (child && typeof child === "object")
      Array.isArray(child) ? child.forEach(validate) : validate(child);
}
for (const path of paths) {
  const response = await get(path),
    html = await response.text();
  assert(html.includes("<h1"), path + " has a readable heading");
  assert.equal(
    html.match(/<link[^>]*rel="canonical"[^>]*href="([^"]+)"/)?.[1],
    origin + path,
    path + " canonical",
  );
  assert(
    !response.headers.get("x-robots-tag")?.includes("noindex"),
    path + " indexable",
  );
  const schemas = [
    ...html.matchAll(
      /<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g,
    ),
  ];
  assert.equal(schemas.length, 1);
  const schema = JSON.parse(schemas[0][1]);
  assert(schema["@graph"].some((n) => n["@type"] === "WebSite"));
  validate(schema);
  graphs.push({ path, schema });
  assert(html.includes('property="og:image"'));
  assert(html.includes('name="twitter:card"'));
  if (isPostPath(path)) {
    const imageURL = html
      .match(/property="og:image" content="([^"]+)"/)?.[1]
      ?.replaceAll("&amp;", "&");
    assert(imageURL);
    const img = await get(imageURL);
    assert(
      img.headers.get("content-type")?.startsWith("image/"),
      "Post preview must load as an image",
    );
  }
}
const root = await fetch(origin + "/", { redirect: "manual" });
assert.equal(root.status, 301);
assert.equal(root.headers.get("location"), "/network");
const robots = await (await get("/robots.txt")).text();
assert(robots.includes("Sitemap: " + origin + "/sitemap.xml"));
assert(robots.includes("Allow: /api/network-v2/files/"));
assert(robots.includes("Allow: /network/posts$"));
for (const path of [
  "/services/not-a-service",
  "/help/not-a-topic",
  "/network/posts/00000000-0000-0000-0000-000000000000",
  "/not-a-company/posts/00000000-0000-0000-0000-000000000000",
])
  assert.equal((await fetch(origin + path)).status, 404);
for (const path of [
  "/signin",
  "/signup",
  "/network/drafts",
  "/providers?trade=Roofing",
])
  assert((await get(path)).headers.get("x-robots-tag")?.includes("noindex"));
console.log(
  JSON.stringify(
    {
      origin,
      sitemapUrls: urls.length,
      companyProfiles: profiles.length,
      publicProjects: projects.length,
      servicePages: services.length,
      companyTypePages: types.length,
      posts: posts.length,
      communities: communities.length,
      guides: guides.length,
      feedPosts: feedPosts.length,
      aiDiscovery: true,
      checkedPages: paths,
      cleanUrls: true,
      status: "passed",
      ...(process.env.SEO_INCLUDE_SCHEMAS ? { graphs } : {}),
    },
    null,
    2,
  ),
);
