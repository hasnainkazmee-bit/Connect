import type { Request } from "express";
import { HttpError } from "./db.js";

export const appOrigin = new URL(
  process.env.APP_ORIGIN || "http://localhost:5173",
).origin;

// Keep the previous hostname usable for installed clients while Colabb moves to
// its new canonical domain. The legacy origin is an exact allowlist entry, not
// a suffix or a wildcard for other Sunhub subdomains.
export const allowedAppOrigins = new Set(
  [appOrigin, process.env.APP_LEGACY_ORIGIN]
    .filter((value): value is string => !!value)
    .map((value) => new URL(value).origin),
);

export function requestAppOrigin(req: Request): string {
  const host = req.get("host");
  if (!host || host !== host.trim())
    throw new HttpError(400, "Unrecognized app host.");
  // The public Host reaches us through more than one proxy. Select the full
  // configured origin by exact host, rather than trusting a forwarded scheme.
  const selected = [...allowedAppOrigins].find(
    (value) => new URL(value).host === host.toLowerCase(),
  );
  if (!selected) throw new HttpError(400, "Unrecognized app host.");
  return selected;
}
