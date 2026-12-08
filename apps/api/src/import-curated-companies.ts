import { readFile } from "node:fs/promises";
import path from "node:path";
import { pool, root, tx } from "./db.js";
import { normalizedName } from "./directory.js";
import { claimUsername } from "./profiles.js";
import { randomUUID } from "node:crypto";
import { reviewedCompanyLogos } from "./company-logo-image.js";
import { deleteStored, storeBuffer } from "./storage.js";

type Product = {
  key: string; category: "solar-modules" | "inverters" | "battery-storage";
  name: string; detail: string; originNote: string; sourceUrl: string; originSourceUrl: string;
};
type Credential = {
  key: string; title: string; organization: string; scopeDetail: string;
  description: string; sourceUrl: string; basis: "company" | "issuer";
  category?: "certification" | "qualification";
  scope?: "company" | "product";
  validUntil?: string;
};
type Company = {
  name: string; slug: string; type: "Manufacturer" | "Developer"; website: string;
  location: string; tagline: string; description: string; services: string[];
  audiences: string[]; source: string; logo?: string;
  logoSource?: string;
  serviceAreas?: string[];
  products: Product[]; credentials: Credential[];
};
type Batch = { checkedAt: string; method: string; companies: Company[] };

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const newOnly = args.includes("--new-only");
const logoDir = args.find((arg) => arg.startsWith("--logo-dir="))?.slice(11);
const fileAt = args.indexOf("--file");
if (args.some((arg) => arg.startsWith("--") && !["--apply", "--file", "--new-only"].includes(arg) && !/^--logo-dir=.+$/.test(arg)) ||
    (fileAt >= 0 && (!args[fileAt + 1] || args[fileAt + 1].startsWith("--"))) ||
    args.filter((arg) => arg === "--apply").length > 1 ||
    args.filter((arg) => arg === "--file").length > 1 ||
    args.filter((arg) => arg === "--new-only").length > 1 ||
    args.filter((arg) => arg.startsWith("--logo-dir=")).length > 1 ||
    args.some((arg, i) => !arg.startsWith("--") && i !== fileAt + 1))
  throw new Error("Use [--file data/company-research/<batch>.json] [--new-only] [--logo-dir=path] [--apply]; default is a dry run.");
const batchPath = fileAt >= 0 ? args[fileAt + 1] : "data/company-research/manufacturers-developers-2026-12-03.json";
if (!/^data\/company-research\/[a-z0-9][a-z0-9-]*\.json$/.test(batchPath))
  throw new Error("Batch file must be a JSON file in data/company-research.");
const batch = JSON.parse(await readFile(path.join(root, batchPath), "utf8")) as Batch;
const host = (url: string) => new URL(url).hostname.toLowerCase().replace(/^www\./, "");
const allowed = (url: string, website: string) => {
  if (typeof url !== "string" || !url.startsWith("https://")) return false;
  const source = host(url);
  const own = host(website);
  return url.startsWith("https://") &&
    (source === own || source.endsWith("." + own) ||
      (own === "us.qcells.com" && source === "media.qcells.com") ||
      (own === "enphase.com" && source === "newsroom.enphase.com") ||
      (own === "fluenceenergy.com" && source === "ir.fluenceenergy.com"));
};
if (!batch.checkedAt || !batch.method || !Array.isArray(batch.companies) || !batch.companies.length)
  throw new Error("Curated batch metadata or companies missing.");
if (new Set(batch.companies.map((c) => c.slug)).size !== batch.companies.length)
  throw new Error("Duplicate slug in curated batch.");
if (new Set(batch.companies.map((c) => host(c.website))).size !== batch.companies.length ||
    new Set(batch.companies.map((c) => normalizedName(c.name))).size !== batch.companies.length)
  throw new Error("Duplicate company identity/domain in curated batch.");
for (const c of batch.companies) {
  if (!/^[a-z][a-z0-9-]{1,29}$/.test(c.slug) || !["Manufacturer", "Developer"].includes(c.type))
    throw new Error(`Invalid company identity: ${c.name}`);
  if (!c.audiences.length || c.audiences.some((value) => !["Residential", "Commercial", "Utility-scale"].includes(value)))
    throw new Error(`Unsupported directory audience: ${c.name}`);
  if (!Array.isArray(c.products) || !Array.isArray(c.credentials) ||
      c.products.some((p) => !p.key || !p.name || !p.detail || !p.originNote ||
        !["solar-modules", "inverters", "battery-storage"].includes(p.category)) ||
      c.credentials.some((v) => !v.key || !v.title || !v.scopeDetail || !v.description ||
        !["company", "issuer"].includes(v.basis)))
    throw new Error(`Invalid product or credential evidence: ${c.name}`);
  if (c.description.length < 120 || c.tagline.length > 200 || !c.services.length ||
      ![c.source, ...(c.logoSource ? [c.logoSource] : []), ...c.products.flatMap((p) => [p.sourceUrl, p.originSourceUrl]), ...c.credentials.map((v) => v.sourceUrl)].every((u) => allowed(u, c.website)))
    throw new Error(`Incomplete or external evidence: ${c.name}`);
  if (!!c.logo !== !!c.logoSource)
    throw new Error(`Logo provenance missing: ${c.name}`);
  if (c.serviceAreas !== undefined && (!Array.isArray(c.serviceAreas) ||
      c.serviceAreas.some((value) => typeof value !== "string" || !value.trim())))
    throw new Error(`Invalid service areas: ${c.name}`);
  if (c.credentials.some((v) => v.scope !== undefined && !["company", "product"].includes(v.scope)))
    throw new Error(`Invalid credential scope: ${c.name}`);
  if (c.credentials.some((v) => v.validUntil !== undefined &&
      (!/^\d{4}-\d{2}-\d{2}$/.test(v.validUntil) || Number.isNaN(Date.parse(v.validUntil)))))
    throw new Error(`Invalid credential validity: ${c.name}`);
  if (c.type === "Developer" && (c.products.length || c.credentials.length))
    throw new Error(`Developer product/credential needs individual review: ${c.name}`);
}

// Validate every archived asset before starting a transaction, including dry runs.
// Store the reviewed bytes locally so profile logos never depend on third-party sites.
const reviewed = logoDir ? await reviewedCompanyLogos(logoDir) : null;
const logos = new Map<string, Buffer>();
if (reviewed) for (const c of batch.companies) {
  // A researched profile may have no publicly accessible brand artwork. Keep
  // the normal initials fallback instead of hotlinking a blocked/broken logo.
  if (!c.logo) continue;
  logos.set(c.slug, await reviewed.read(c.logo));
}
const storedAssets: { backend: string; key: string }[] = [];
let committed = false;

try {
  const results = await tx(async (db) => {
    await db.query("SELECT pg_advisory_xact_lock(20261203)");
    const existing = (await db.query<{ id: string; name: string; slug: string; website: string; listing_status: string; profile_archived_at: Date | null }>(
      "SELECT id,name,slug,website,listing_status,profile_archived_at FROM companies WHERE NOT is_demo",
    )).rows;
    if (newOnly) for (const c of batch.companies) {
      const matches = existing.filter((x) => x.slug === c.slug || normalizedName(x.name) === normalizedName(c.name) ||
        (x.website && (host(x.website) === host(c.website) || host(x.website).endsWith("." + host(c.website)) || host(c.website).endsWith("." + host(x.website)))));
      if (matches.length) throw new Error(`New-only import would modify an existing company: ${c.name} (${matches.map((x) => x.name).join(", ")})`);
    }
    const results: { name: string; action: string; products: number; credentials: number }[] = [];
    for (const c of batch.companies) {
      const exact = existing.find((x) => x.slug === c.slug || normalizedName(x.name) === normalizedName(c.name));
      if (exact?.profile_archived_at) {
        results.push({ name: c.name, action: "archived profile preserved", products: 0, credentials: 0 });
        continue;
      }
      const domainMatches = existing.filter((x) => x.website && host(x.website) === host(c.website));
      if (domainMatches.some((x) => x.id !== exact?.id) || (exact && exact.website && host(exact.website) !== host(c.website)))
        throw new Error(`Company identity/domain conflict: ${c.name}`);
      if (exact?.listing_status === "managed") {
        results.push({ name: c.name, action: "managed profile preserved", products: 0, credentials: 0 });
        continue;
      }
      if (existing.some((x) => x.slug === c.slug && x.id !== exact?.id))
        throw new Error(`Slug conflict: ${c.slug}`);
      results.push({ name: c.name, action: exact ? "enrich unclaimed" : "create unclaimed", products: c.products.length, credentials: c.credentials.length });
      if (!apply) continue;
      let id = exact?.id;
      if (id) {
        await db.query(
          `UPDATE companies SET name=$2,type=$3,location=$4,tagline=$5,description=$6,services=$7,audiences=$8,
           source_url=$9,source_checked_at=$10,logo_url=CASE WHEN logo_url='' THEN $11 ELSE logo_url END
           WHERE id=$1 AND listing_status='unclaimed'`,
          [id, c.name, c.type, c.location, c.tagline, c.description, c.services, c.audiences, c.source, batch.checkedAt, c.logo || ""],
        );
      } else {
        id = (await db.query<{ id: string }>(
          `INSERT INTO companies(slug,name,type,location,tagline,description,services,service_areas,
           website,logo_url,cover_url,logo_style,listing_status,audiences,source_url,source_checked_at)
           VALUES($1,$2,$3,$4,$5,$6,$7,$13,$8,$9,'','building','unclaimed',$10,$11,$12) RETURNING id`,
          [c.slug, c.name, c.type, c.location, c.tagline, c.description, c.services, c.website, c.logo || "", c.audiences, c.source, batch.checkedAt, c.serviceAreas ?? ["United States"]],
        )).rows[0].id;
        const logo = logos.get(c.slug);
        if (logo) {
          const key = `curated-logos/${randomUUID()}.webp`;
          const stored = await storeBuffer(key, logo, "image/webp");
          storedAssets.push({ backend: stored.storage_backend, key });
          const asset = (await db.query<{ id: string }>(
            `INSERT INTO company_assets(company_id,storage_name,storage_backend,mime_type,size,sha256)
             VALUES($1,$2,$3,'image/webp',$4,$5) RETURNING id`,
            [id, key, stored.storage_backend, logo.length, stored.sha256],
          )).rows[0];
          await db.query("UPDATE companies SET logo_url=$2 WHERE id=$1", [id, `/api/company-assets/${asset.id}`]);
        }
        await claimUsername(db, id, c.slug);
        await db.query(
          "INSERT INTO company_claim_domains(company_id,domain,source_url) VALUES($1,$2,$3) ON CONFLICT DO NOTHING",
          [id, host(c.website), c.website],
        );
      }
      for (const p of c.products)
        await db.query(
          `INSERT INTO company_product_lines(company_id,key,category,name,detail,origin_note,source_url,origin_source_url,checked_at)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)
           ON CONFLICT(company_id,key) DO UPDATE SET category=$3,name=$4,detail=$5,origin_note=$6,
           source_url=$7,origin_source_url=$8,checked_at=$9`,
          [id, p.key, p.category, p.name, p.detail, p.originNote, p.sourceUrl, p.originSourceUrl, batch.checkedAt],
        );
      for (const v of c.credentials)
        await db.query(
          `INSERT INTO company_credentials(company_id,catalog_key,category,title,organization,scope,scope_detail,
           description,source_url,evidence_basis,checked_at,valid_until)
           VALUES($1,$2,$3,$4,$5,$11,$6,$7,$8,$9,$10,$12)
           ON CONFLICT(company_id,catalog_key) DO UPDATE SET category=$3,title=$4,organization=$5,scope_detail=$6,
           description=$7,source_url=$8,evidence_basis=$9,checked_at=$10,scope=$11,
           valid_until=$12,updated_at=now()`,
          [id, `curated-${batch.checkedAt.replaceAll("-", "")}:${v.key}`, v.category || "certification", v.title, v.organization, v.scopeDetail, v.description, v.sourceUrl, v.basis, batch.checkedAt, v.scope || "product", v.validUntil || null],
        );
    }
    return results;
  });
  committed = true;
  console.log(JSON.stringify({ mode: apply ? "applied" : "dry-run", checkedAt: batch.checkedAt, method: batch.method, results }, null, 2));
} finally {
  if (!committed) for (const asset of storedAssets)
    await deleteStored(asset.backend, asset.key).catch(() => {});
  await pool.end();
}
