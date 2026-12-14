import express, { type Request, type RequestHandler } from "express";
import path from "node:path";
import { readdirSync } from "node:fs";
import { root } from "./db.js";

export type WebUI = "connect" | "colabb";
const cookieName = "connect_web_ui";
export function selectedWebUI(req: Pick<Request, "headers">): WebUI {
  // Installed clients retain their existing bridge and layout until a native release.
  if (/ConnectMac\/|ConnectWindows\/|ConnectAndroid\//.test(req.headers["user-agent"] || "")) return "connect";
  const selected = (req.headers.cookie || "").split(";").map(v => v.trim()).find(v => v.startsWith(cookieName + "="))?.slice(cookieName.length + 1);
  if (selected === "connect" || selected === "colabb") return selected;
  return process.env.CONNECT_WEB_UI === "colabb" ? "colabb" : "connect";
}
export const webDist = (ui: WebUI) => path.join(root, ui === "colabb" ? "apps/colabb/dist" : "apps/web/dist");

// Company posts belong to the retained Connect interface. Keep this boundary
// on the social routers only: job activity and proof have separate APIs.
export const connectCompanyUpdatesOnly: RequestHandler = (req, res, next) => {
  if (selectedWebUI(req) === "connect") return next();
  res.status(404).json({ error: "Company updates are not available in Colabb." });
};

export function webUIRoutes() {
  const router = express.Router();
  router.get("/_interface/:ui", (req, res) => {
    if (req.params.ui !== "connect" && req.params.ui !== "colabb") return res.sendStatus(404);
    res.cookie(cookieName, req.params.ui, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 365 * 86400000 });
    res.set("Cache-Control", "no-store").redirect(303, "/");
  });
  router.get("/push-sw.js", (req, res, next) => {
    res.vary("Cookie");
    res.vary("User-Agent");
    res.set({"Cache-Control":"no-store, max-age=0", "CDN-Cache-Control":"no-store", "Cloudflare-CDN-Cache-Control":"no-store", "Service-Worker-Allowed":"/"});
    res.sendFile(path.join(webDist(selectedWebUI(req)), "push-sw.js"), {cacheControl:false,lastModified:false}, error => { if(error) next(error); });
  });
  const staticOptions = {index:false as const, setHeaders(res: import("express").Response, file: string) {
    if (/[/\\]assets[/\\][\w.-]+-[\w-]{8,}\.(?:js|css)$/.test(file)) res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    // Build-time HTML fragments are resources, never additional public pages.
    if (file.endsWith(".html")) res.setHeader("X-Robots-Tag", "noindex");
  }};
  const staticUI = {connect:express.static(webDist("connect"), staticOptions), colabb:express.static(webDist("colabb"), staticOptions)};
  // Only negotiate variants produced by this release for Colabb's own
  // immutable files. Keep range requests and the cross-release fallback intact.
  const assets = path.join(webDist("colabb"), "assets");
  const variants = new Set<string>();
  try {
    for (const file of readdirSync(assets)) {
      if (/^[\w.-]+-[\w-]{8,}\.(?:js|css)\.(?:br|gz)$/.test(file)) variants.add(file);
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  router.get("/assets/:name", (req, res, next) => {
    const name = req.params.name;
    if (!variants.has(name + ".br") || selectedWebUI(req) !== "colabb") return next();
    res.vary("Accept-Encoding");
    res.vary("Cookie");
    res.vary("User-Agent");
    if (!req.headers["accept-encoding"] || req.headers.range) return next();
    const encoding = req.acceptsEncodings("br", "gzip", "identity");
    if (encoding !== "br" && encoding !== "gzip") return next();
    const file = name + (encoding === "br" ? ".br" : ".gz");
    if (!variants.has(file)) return next();
    res.type(name.endsWith(".css") ? "css" : "js");
    res.set("Content-Encoding", encoding);
    res.sendFile(path.join(assets, file), { immutable: true, maxAge: "1y" });
  });
  router.use("/brand", express.static(path.join(webDist("colabb"), "brand"), {index:false}));
  router.use((req,res,next) => {
    res.vary("Cookie");
    res.vary("User-Agent");
    const ui=selectedWebUI(req);
    staticUI[ui](req,res,() => {
      // Old open tabs can finish loading their immutable, hashed chunks after a switch.
      if (/^\/assets\/[\w.-]+-[\w-]{8,}\.(?:js|css)$/.test(req.path)) return staticUI[ui === "colabb" ? "connect" : "colabb"](req,res,next);
      next();
    });
  });
  return router;
}
