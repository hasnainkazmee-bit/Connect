// Exercise the actual production media handler, Sharp and FFmpeg. Everything
// stays inside a disposable container; no database or external request is used.
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import http from "node:http";
import { once } from "node:events";
import express from "/app/node_modules/express/index.js";
import sharp from "/app/node_modules/sharp/lib/index.js";
import { networkMedia } from "/app/apps/api/dist/network-media.js";

const uploads = await fs.mkdtemp("/tmp/colabb-media-smoke-");
process.env.UPLOAD_DIR = uploads;
const id = randomUUID();
const bytes = await fs.readFile("/tmp/clip.webm");
await fs.mkdir(`${uploads}/network`);
await fs.writeFile(`${uploads}/network/${id}`, bytes);
const sha256 = createHash("sha256").update(bytes).digest("hex");
let allowed = true,
  checks = 0;
const auth = http.createServer((req, res) => {
  checks++;
  assert.equal(req.url, `/network-v2/files/${id}?metadata=1`);
  assert.equal(req.headers.cookie, "connect_session=synthetic");
  res.writeHead(allowed ? 200 : 404, { "content-type": "application/json" });
  res.end(
    JSON.stringify(
      allowed ? { mime_type: "video/webm", sha256 } : { error: "Not found" },
    ),
  );
});
auth.listen(0, "127.0.0.1");
await once(auth, "listening");
process.env.JOBS_SERVICE_URL = `http://127.0.0.1:${auth.address().port}`;
const app = express();
app.get("/files/:id", networkMedia);
app.use((error, req, res, next) =>
  res.status(error.status || 500).json({ error: error.message }),
);
const server = app.listen(0, "127.0.0.1");
await once(server, "listening");
const url = `http://127.0.0.1:${server.address().port}/files/${id}?poster=1&width=320`;
const headers = { cookie: "connect_session=synthetic" };
try {
  const first = await fetch(url, { headers });
  assert.equal(first.status, 200, await first.clone().text());
  assert.equal(first.headers.get("content-type"), "image/webp");
  assert.equal(
    first.headers.get("cache-control"),
    "private, no-cache, must-revalidate",
  );
  assert.equal(first.headers.get("vary"), "Cookie");
  const image = Buffer.from(await first.arrayBuffer());
  const meta = await sharp(image).metadata();
  assert.equal(meta.format, "webp");
  assert.equal(meta.width, 320);
  assert.equal(meta.height, 180);
  const conditional = {
    ...headers,
    "if-none-match": first.headers.get("etag"),
  };
  const unchanged = await fetch(url, { headers: conditional });
  assert.equal(unchanged.status, 304);
  assert.equal(checks, 2, "A cached poster must still recheck access");
  allowed = false;
  const revoked = await fetch(url, { headers: conditional });
  assert.equal(revoked.status, 404);
  assert.equal(revoked.headers.get("cache-control"), "no-store");
  assert.equal(checks, 3);
  console.log(
    "Production video poster: WebP 320x180; private revalidation; revoked access denied.",
  );
} finally {
  server.closeAllConnections();
  auth.closeAllConnections();
  await Promise.all([
    new Promise((r) => server.close(r)),
    new Promise((r) => auth.close(r)),
  ]);
  await fs.rm(uploads, { recursive: true, force: true });
}
