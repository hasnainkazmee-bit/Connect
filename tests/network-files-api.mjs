// Run against the isolated full API + Rust gateway; never production.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import sharp from "sharp";
import pg from "pg";
import { mp4OfSize } from "./fixtures/video.mjs";
const database = new URL(
  process.env.DATABASE_URL ||
    "postgres://sunhub:sunhub_local@127.0.0.1:5438/colabb_network_ui_v2_test",
);
assert.ok(
  ["localhost", "127.0.0.1"].includes(database.hostname) &&
    database.pathname.endsWith("_test"),
  "Use a local test database",
);
const db = new pg.Pool({ connectionString: database.href });
const base = process.env.API_TEST_URL || "http://localhost:4410";
if (!["localhost", "127.0.0.1"].includes(new URL(base).hostname))
  throw Error("Local test services only");
const prefix = "Network " + randomUUID().slice(0, 8),
  password = "ColabbNetworkLocalTest123!";
let checks = 0;
async function call(path, actor, method = "GET", body, expected) {
  const r = await fetch(base + path, {
    method,
    headers: {
      ...(actor ? { cookie: actor.cookie } : {}),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await r.json().catch(() => null);
  if (expected)
    assert.equal(
      r.status,
      expected,
      `${method} ${path}: ${JSON.stringify(data)}`,
    );
  else
    assert.ok(r.ok, `${method} ${path} ${r.status}: ${JSON.stringify(data)}`);
  checks++;
  return data;
}
async function account(name) {
  const email = `network-${randomUUID()}@example.test`;
  const r = await fetch(base + "/api/auth/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      name,
      companyName: prefix + " " + name,
      email,
      password,
    }),
  });
  assert.equal(r.status, 201);
  const body = await r.json();
  const cookie = r.headers.get("set-cookie").split(";")[0];
  const a = {
    name,
    email,
    password,
    cookie,
    user: body.user.id,
    company: body.activeCompanyId,
  };
  await db.query(
    "UPDATE users SET email_verified_at=now() WHERE id=$1 AND email=$2",
    [a.user, email],
  );
  await call("/api/onboarding/complete", a, "POST", { followIds: [] });
  return a;
}
const n = "/api/network-v2";
const owner = await account("Host"),
  member = await account("Member"),
  outsider = await account("Other company");
const topic = {
  id: randomUUID(),
  label: "Modules",
  version: 1,
  fields: [
    {
      id: randomUUID(),
      label: "Quantity",
      type: "number",
      required: true,
      unit: "modules",
      min: 1,
      step: 1,
    },
  ],
};
const { community } = await call(n + "/communities", owner, "POST", {
  name: prefix + " Equipment",
  description:
    "An isolated equipment sourcing community for Network verification.",
  visibility: "private",
  join_policy: "approval",
  rules: [{ title: "Clear requests", body: "Include quantity and location." }],
  topics: [topic],
  post_types: [
    { id: randomUUID(), label: "Equipment request", kind: "sourcing" },
  ],
  require_topic: true,
});
await call(`${n}/communities/${community.id}/membership`, member, "POST", {
  action: "join",
});
await call(
  `${n}/communities/${community.id}/members/${member.user}`,
  owner,
  "POST",
  { action: "approve" },
);
const pdf = Buffer.from("%PDF-1.7\nIsolated network plan\n%%EOF");
const uploadId = randomUUID();
async function upload(
  actor,
  query,
  bytes = pdf,
  mime = "application/pdf",
  expected = 200,
) {
  const r = await fetch(
    base + n + "/files?" + new URLSearchParams({ name: "plan.pdf", ...query }),
    {
      method: "POST",
      headers: { cookie: actor.cookie, "content-type": mime },
      body: bytes,
    },
  );
  const data = await r.json();
  assert.equal(r.status, expected, JSON.stringify(data));
  checks++;
  return data;
}
const { file } = await upload(member, {
  community_id: community.id,
  upload_id: uploadId,
});
assert.equal(
  (await upload(member, { community_id: community.id, upload_id: uploadId }))
    .file.id,
  file.id,
);
checks++;
await upload(
  member,
  { community_id: community.id, upload_id: uploadId },
  Buffer.from("%PDF-different"),
  "application/pdf",
  409,
);
await upload(
  outsider,
  { community_id: community.id },
  pdf,
  "application/pdf",
  403,
);
await upload(
  owner,
  {},
  Buffer.from("<svg><script>alert(1)</script></svg>"),
  "image/svg+xml",
  400,
);
await upload(owner, {}, pdf, "image/png", 400);
await upload(owner, { name: "../../private.pdf" }, pdf, "application/pdf", 400);
assert.equal(
  (await fetch(base + file.url, { headers: { cookie: owner.cookie } })).status,
  404,
);
checks++;
const { post } = await call(n + "/posts", member, "POST", {
  client_id: randomUUID(),
  community_id: community.id,
  kind: "sourcing",
  post_type_id: community.post_types[0].id,
  post_type_version: community.post_types[0].version,
  title: "200 modules needed for a rooftop project",
  body: "Please confirm availability for 200 solar modules and delivery to Cleveland.",
  topic_id: topic.id,
  topic_version: 1,
  answers: [{ field_id: topic.fields[0].id, value: "200" }],
  file_ids: [file.id],
  media_format: "4:5",
  comments_open: true,
});
for (const a of [owner, member]) {
  const r = await fetch(base + file.url + "?preview=1", {
    headers: { cookie: a.cookie },
  });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("x-frame-options"), "SAMEORIGIN");
  assert.match(r.headers.get("content-disposition"), /^inline/);
  assert.equal(
    r.headers.get("cache-control"),
    "private, no-cache, must-revalidate",
  );
  assert.deepEqual(Buffer.from(await r.arrayBuffer()), pdf);
  checks += 5;
}
assert.equal(
  (await fetch(base + file.url, { headers: { cookie: outsider.cookie } }))
    .status,
  404,
);
checks++;
await call(`${n}/posts/${post.id}/comments`, owner, "POST", {
  client_id: randomUUID(),
  body: "Please include the module model and proposed delivery date.",
});
const before = await call("/api/notifications?scope=colabb", member);
assert.ok(
  before.notifications.some((x) => x.url.includes(post.id)),
  "Network reply is visible in global bell",
);
checks++;
await call(
  `${n}/communities/${community.id}/members/${member.user}`,
  owner,
  "POST",
  { action: "remove" },
);
assert.equal(
  (await fetch(base + file.url, { headers: { cookie: member.cookie } })).status,
  404,
);
checks++;
const after = await call("/api/notifications?scope=colabb", member);
assert.ok(
  !after.notifications.some((x) => x.url.includes(post.id)),
  "Private notification disappears on membership removal",
);
checks++;
await call(`${n}/posts/${post.id}`, member, "GET", undefined, 404);
await call(
  `${n}/communities/${community.id}/membership`,
  member,
  "POST",
  { action: "join" },
  403,
);
const invitation = await call(
  `${n}/communities/${community.id}/invitations`,
  owner,
  "POST",
  { email: member.email, role: "member" },
);
await call(
  `${n}/invitations/${invitation.invite_url.split("/").at(-1)}`,
  member,
  "POST",
  { action: "accept" },
);
const image = await fs.readFile("apps/colabb/public/assets/solar.jpg");
const { file: photo } = await upload(
  owner,
  { name: "rooftop.jpg" },
  image,
  "image/jpeg",
);
const actualSize = await sharp(image).metadata();
assert.equal(photo.width, actualSize.width);
assert.equal(photo.height, actualSize.height);
for (const suffix of ["", "?width=320", "?metadata=1"])
  assert.equal((await fetch(base + photo.url + suffix)).status, 404, "Draft images remain private");
checks += 2;
for (const format of ["png", "webp"]) {
  const bytes = await sharp(image).resize(900, 600).toFormat(format).toBuffer();
  const { file: variant } = await upload(
    owner,
    { name: `dimension-check.${format}` },
    bytes,
    `image/${format}`,
  );
  assert.equal(variant.width, 900);
  assert.equal(variant.height, 600);
  const preview = await fetch(base + variant.url + "?width=320", {
    headers: { cookie: owner.cookie },
  });
  assert.equal(preview.status, 200);
  assert.equal(preview.headers.get("content-type"), "image/webp");
  assert.match(preview.headers.get("cache-control"), /private/);
  const dimensions = await sharp(
    Buffer.from(await preview.arrayBuffer()),
  ).metadata();
  assert.equal(dimensions.width, 320);
  const etag = preview.headers.get("etag");
  assert.ok(etag);
  assert.equal(
    (
      await fetch(base + variant.url + "?width=320", {
        headers: { cookie: owner.cookie, "if-none-match": etag },
      })
    ).status,
    304,
  );
  assert.equal(
    (
      await fetch(base + variant.url + "?width=320", {
        headers: { cookie: outsider.cookie, "if-none-match": etag },
      })
    ).status,
    404,
  );
  checks += 8;
}
const publicPost = await call(n + "/posts", owner, "POST", {
  client_id: randomUUID(),
  kind: "post",
  title: "",
  body: "A look at the work happening on site. Our next rooftop installation is underway.",
  answers: [],
  file_ids: [photo.id],
  media_format: "4:5",
  comments_open: true,
});
const publicPhoto = await fetch(base + photo.url);
assert.equal(publicPhoto.status, 200);
assert.deepEqual(Buffer.from(await publicPhoto.arrayBuffer()), image);
const publicPreview = await fetch(base + photo.url + "?width=320");
assert.equal(publicPreview.status, 200);
assert.equal(publicPreview.headers.get("content-type"), "image/webp");
const publicEtag = publicPreview.headers.get("etag");
await publicPreview.arrayBuffer();
assert.match(publicPreview.headers.get("cache-control"), /must-revalidate/);
// Access is rechecked even for an already-cached derivative if a post is hidden.
await db.query("UPDATE network_posts SET status='removed' WHERE id=$1", [publicPost.post.id]);
assert.equal((await fetch(base + photo.url + "?width=320", {headers:{"if-none-match":publicEtag}})).status, 404);
await db.query("UPDATE network_posts SET status='published' WHERE id=$1", [publicPost.post.id]);
assert.equal((await fetch(base + file.url)).status, 404, "Private community documents remain private");
checks += 10;
const commentMarker = Buffer.alloc(65535);
commentMarker.set([0xff, 0xfe, 0xff, 0xfd]);
const largeImage = Buffer.concat([
  image.subarray(0, -2),
  ...Array.from({ length: 16 }, () => commentMarker),
  image.subarray(-2),
]);
const largeUploadId = randomUUID(),
  chunkSize = 768 * 1024;
const partCount = Math.ceil(largeImage.length / chunkSize);
for (let part = 0; part < partCount; part++) {
  const response = await fetch(
    base +
      n +
      "/files/chunks?" +
      new URLSearchParams({
        name: "large-rooftop.jpg",
        purpose: "post",
        upload_id: largeUploadId,
        part: String(part),
        total: String(partCount),
      }),
    {
      method: "POST",
      headers: {
        cookie: owner.cookie,
        "content-type": "application/octet-stream",
      },
      body: largeImage.subarray(part * chunkSize, (part + 1) * chunkSize),
    },
  );
  assert.equal(response.status, 200, await response.text());
  checks++;
}
const resumed = await call(
  n +
    "/files/chunks?" +
    new URLSearchParams({
      name: "large-rooftop.jpg",
      purpose: "post",
      upload_id: largeUploadId,
    }),
  owner,
);
assert.equal(resumed.parts.length, partCount);
checks++;
const { file: largePhoto } = await upload(
  owner,
  {
    name: "large-rooftop.jpg",
    upload_id: largeUploadId,
    parts: String(partCount),
  },
  Buffer.alloc(0),
  "image/jpeg",
);
const repeated = await upload(
  owner,
  {
    name: "large-rooftop.jpg",
    upload_id: largeUploadId,
    parts: String(partCount),
  },
  Buffer.alloc(0),
  "image/jpeg",
);
assert.equal(repeated.file.id, largePhoto.id);
checks++;
const largeRead = await fetch(base + largePhoto.url, {
  headers: { cookie: owner.cookie },
});
assert.equal(largeRead.status, 200);
assert.deepEqual(Buffer.from(await largeRead.arrayBuffer()), largeImage);
checks += 2;
const { file: secondPhoto } = await upload(
  owner,
  { name: "second-rooftop.jpg" },
  image,
  "image/jpeg",
);
const { post: album } = await call(n + "/posts", owner, "POST", {
  client_id: randomUUID(),
  kind: "post",
  title: "",
  body: "Two views of the rooftop.",
  answers: [],
  file_ids: [largePhoto.id, secondPhoto.id],
  media_format: "4:5",
  comments_open: true,
});
assert.deepEqual(
  album.files.map((f) => f.id),
  [largePhoto.id, secondPhoto.id],
);
checks++;
const clipBytes = await fs.readFile("tests/fixtures/clip.webm");
const { file: clip } = await upload(
  owner,
  { name: "clip.webm", width: "320", height: "240" },
  clipBytes,
  "video/webm",
);
const { post: videoPost } = await call(n + "/posts", owner, "POST", {
  client_id: randomUUID(),
  kind: "post",
  title: "",
  body: "A short site clip.",
  answers: [],
  file_ids: [clip.id],
  media_format: "4:5",
  comments_open: true,
});
assert.equal(videoPost.files[0].mime_type, "video/webm");
checks++;
const clipRead = await fetch(base + clip.url, {
  headers: { range: "bytes=0-1023" },
});
assert.equal(clipRead.status, 206);
assert.equal(
  clipRead.headers.get("content-range"),
  `bytes 0-1023/${clipBytes.length}`,
);
assert.deepEqual(
  Buffer.from(await clipRead.arrayBuffer()),
  clipBytes.subarray(0, 1024),
);
checks += 3;
// A normal phone MP4 failed before the first chunk: width/height accidentally
// routed /files/chunks into the image-preview endpoint. Also cross the original
// 12 MB database limit and the former 100 MB video cap through the real gateway.
for (const size of [Math.floor(6.5 * 1024 * 1024), 101 * 1024 * 1024]) {
  const bytes = await mp4OfSize(size);
  const total = Math.ceil(bytes.length / chunkSize);
  const query = {
    name: "Sunhub — RE+ 2026.mp4",
    purpose: "post",
    upload_id: randomUUID(),
    width: "320",
    height: "240",
    size_bytes: String(size),
  };
  const statusUrl = `${n}/files/chunks?${new URLSearchParams(query)}`;
  assert.deepEqual((await call(statusUrl, owner)).parts, []);
  for (let part = 0; part < total; part++) {
    const response = await fetch(
      base + statusUrl + `&part=${part}&total=${total}`,
      {
        method: "POST",
        headers: {
          cookie: owner.cookie,
          "content-type": "application/octet-stream",
        },
        body: bytes.subarray(part * chunkSize, (part + 1) * chunkSize),
      },
    );
    assert.equal(response.status, 200, await response.text());
    if (part === 0) {
      const resumed = await call(statusUrl, owner);
      assert.deepEqual(resumed.parts, [{ part: 0, size: chunkSize }]);
    }
  }
  const { file: mp4 } = await upload(
    owner,
    { ...query, parts: String(total) },
    Buffer.alloc(0),
    "video/mp4",
  );
  assert.equal(mp4.size_bytes, size);
  assert.equal(mp4.width, 320);
  assert.equal(mp4.height, 240);
  assert.equal(
    (
      await upload(
        owner,
        { ...query, parts: String(total) },
        Buffer.alloc(0),
        "video/mp4",
      )
    ).file.id,
    mp4.id,
  );
  const range = await fetch(base + mp4.url, {
    headers: { cookie: owner.cookie, range: "bytes=0-1023" },
  });
  assert.equal(range.status, 206);
  assert.equal(range.headers.get("content-range"), `bytes 0-1023/${size}`);
  assert.deepEqual(
    Buffer.from(await range.arrayBuffer()),
    bytes.subarray(0, 1024),
  );
  const poster = await fetch(base + mp4.url + "?poster=1&width=320", {
    headers: { cookie: owner.cookie },
  });
  assert.equal(poster.status, 200, "A playable MP4 produces a poster");
  assert.equal(
    (await sharp(Buffer.from(await poster.arrayBuffer())).metadata()).format,
    "webp",
  );
  assert.equal((await fetch(base + mp4.url + "?poster=1&width=320")).status, 404, "Unpublished video poster stays private");
  const { post: published } = await call(n + "/posts", owner, "POST", {
    client_id: randomUUID(),
    kind: "post",
    body: "Video upload check.",
    file_ids: [mp4.id],
    media_format: "4:5",
    comments_open: true,
  });
  assert.equal(published.files[0].size_bytes, size);
  const publicPoster = await fetch(base + mp4.url + "?poster=1&width=320");
  assert.equal(publicPoster.status, 200, "Published video poster is public");
  assert.equal((await sharp(Buffer.from(await publicPoster.arrayBuffer())).metadata()).format, "webp");
  checks += 10;
}
// Reject an upload that cannot fit before sending its bytes, preserving the
// reserve for the rest of the app. No real disk-filling test is necessary.
await call(
  n +
    "/files/chunks?" +
    new URLSearchParams({
      name: "capacity-check.mp4",
      upload_id: randomUUID(),
      width: "320",
      height: "240",
      size_bytes: String(Number.MAX_SAFE_INTEGER),
    }),
  owner,
  "GET",
  undefined,
  507,
);
if (process.env.NETWORK_UI_FIXTURES)
  await fs.writeFile(
    process.env.NETWORK_UI_FIXTURES,
    JSON.stringify(
      {
        base,
        owner,
        member,
        outsider,
        community,
        post,
        publicPost: publicPost.post,
      },
      null,
      2,
    ),
    { mode: 0o600 },
  );
await db.end();
console.log(
  `Network files and global-notification integration: ${checks} checks passed.`,
);
