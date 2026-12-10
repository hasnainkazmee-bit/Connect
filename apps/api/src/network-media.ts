import type { RequestHandler } from "express";
import sharp from "sharp";
import fs from "node:fs/promises";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { root, HttpError } from "./db.js";

const execute = promisify(execFile);
const pending = new Map<string, Promise<void>>();
// Originals and derivative files live on the same backed-up attachment volume.
// A derivative is never returned until Rust has checked CURRENT post access.
export const networkMedia: RequestHandler = async (req, res, next) => {
  if (!req.query.width && req.query.poster !== "1") return next();
  try {
    const id = String(req.params.id);
    if (!/^[0-9a-f-]{36}$/i.test(id))
      throw new HttpError(404, "File not found.");
    const width = Number(req.query.width || 640);
    if (![320, 640, 1080].includes(width))
      throw new HttpError(400, "Choose a supported image size.");
    const upstream = new URL(
      `/network-v2/files/${id}?metadata=1`,
      process.env.JOBS_SERVICE_URL || "http://127.0.0.1:4201",
    );
    const access = await fetch(upstream, {
      headers: { cookie: req.headers.cookie || "" },
      signal: AbortSignal.timeout(15000),
    });
    if (!access.ok) {
      res
        .status(access.status)
        .set("Cache-Control", "no-store")
        .json({ error: "This file is no longer available to your account." });
      return;
    }
    const meta = (await access.json()) as { mime_type: string; sha256: string; public_read?: boolean };
    const poster = req.query.poster === "1";
    if (
      !(poster
        ? meta.mime_type.startsWith("video/")
        : meta.mime_type.startsWith("image/")) ||
      !/^[a-f0-9]{64}$/.test(meta.sha256)
    )
      throw new HttpError(400, "This file does not support that preview.");
    const key = `${id}-${meta.sha256}-${poster ? "poster" : "image"}-${width}-v1`;
    const etag = `"${key}"`;
    res.set({
      "Cache-Control": "private, no-cache, must-revalidate",
      "X-Robots-Tag": meta.public_read ? "index,follow,max-image-preview:large" : "noindex",
      Vary: "Cookie",
      ETag: etag,
    });
    if (req.headers["if-none-match"] === etag) {
      res.status(304).end();
      return;
    }
    const base = path.resolve(root, process.env.UPLOAD_DIR || "uploads");
    const cache = path.join(base, "network-derivatives");
    const output = path.join(cache, `${key}.webp`);
    const source = path.join(base, "network", id);
    try {
      await fs.access(output);
    } catch {
      let work = pending.get(key);
      if (!work) {
        if (pending.size >= 3)
          throw new HttpError(
            503,
            "The preview is being prepared. Please try again.",
          );
        work = (async () => {
          await fs.mkdir(cache, { recursive: true });
          const temporary = output + ".tmp";
          const frame = output + ".jpg";
          try {
            if (poster)
              await execute(
                "ffmpeg",
                [
                  "-nostdin",
                  "-loglevel",
                  "error",
                  "-threads",
                  "1",
                  "-i",
                  source,
                  "-frames:v",
                  "1",
                  "-vf",
                  `scale=${width}:-2`,
                  "-y",
                  frame,
                ],
                { timeout: 20000, maxBuffer: 65536 },
              );
            await sharp(poster ? frame : source, {
              limitInputPixels: 100_000_000,
            })
              .rotate()
              .resize({ width, withoutEnlargement: true })
              .webp({ quality: 80 })
              .toFile(temporary);
            await fs.rename(temporary, output);
          } finally {
            await fs.rm(temporary, { force: true }).catch(() => {});
            await fs.rm(frame, { force: true }).catch(() => {});
          }
        })().finally(() => pending.delete(key));
        pending.set(key, work);
      }
      await work;
    }
    res
      .type("image/webp")
      .sendFile(output, { cacheControl: false, lastModified: false });
  } catch (error) {
    next(error);
  }
};
