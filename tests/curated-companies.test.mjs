import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import pg from "pg";

// Run only against a fresh, disposable database; never a copied production DB.
const url = new URL(process.env.TEST_DATABASE_URL || "postgres://localhost/panel_import_test");
assert.ok(url.pathname.endsWith("_test") && ["localhost", "127.0.0.1"].includes(url.hostname));
const db = new pg.Pool({ connectionString: url.href });
const uploads = await mkdtemp(path.join(tmpdir(), "colabb-curated-test-"));
const fixture = `data/company-research/test-curated-${process.pid}.json`;
const batchPath = "data/company-research/solar-panels-2026-12-08.json";
const logoDir = "data/company-research/solar-panels-2026-12-08-logos";
const batch = JSON.parse(await readFile(batchPath, "utf8"));
const env = { ...process.env, DATABASE_URL: url.href, STORAGE_BACKEND: "local", UPLOAD_DIR: uploads, NODE_ENV: "test" };
const count = async (table) => Number((await db.query(`SELECT count(*) n FROM ${table}`)).rows[0].n);
function run(file, args = [], ok = true) {
  const p = spawnSync(process.execPath, ["apps/api/dist/import-curated-companies.js", "--file", file, `--logo-dir=${logoDir}`, ...args], { env, encoding: "utf8" });
  assert.equal(p.status === 0, ok, p.stderr || p.stdout);
  return ok ? JSON.parse(p.stdout) : p.stderr;
}
async function custom(companies, args, ok = true) {
  await writeFile(fixture, JSON.stringify({ ...batch, companies }));
  return run(fixture, args, ok);
}
const fresh = (suffix) => {
  const c = structuredClone(batch.companies[0]);
  c.name = `Curated Test ${suffix}`; c.slug = `curated-test-${suffix}`;
  const old = new URL(c.website).hostname;
  const website = `curated-test-${suffix}.example`;
  c.website = `https://${website}/`;
  for (const key of ["source", "logoSource"]) if (c[key]) c[key] = c[key].replace(old, website);
  for (const p of c.products) for (const key of ["sourceUrl", "originSourceUrl"]) p[key] = p[key].replace(old, website);
  return c;
};
try {
  assert.equal(await count("companies"), 0, "A fresh isolated database is required");
  const dry = run(batchPath, ["--new-only"]);
  assert.equal(dry.results.length, 100);
  assert.ok(dry.results.every(r => r.action === "create unclaimed"));
  assert.equal(await count("companies"), 0);
  assert.equal((await readdir(uploads)).length, 0);
  run(batchPath, ["--new-only", "--apply"]);
  assert.equal(await count("companies"), 100);
  assert.equal(await count("company_product_lines"), 100);
  assert.equal(await count("company_credentials"), 10);
  assert.equal(Number((await db.query("SELECT count(*) n FROM company_credentials WHERE valid_until IS NOT NULL")).rows[0].n), 3);
  assert.equal(await count("company_assets"), batch.companies.filter(c => c.logo).length);
  assert.equal(Number((await db.query("SELECT count(*) n FROM companies WHERE listing_status='unclaimed' AND cardinality(service_areas)=0")).rows[0].n), 100);
  const scopes = (await db.query("SELECT scope,count(*)::int n FROM company_credentials GROUP BY scope")).rows;
  assert.deepEqual(Object.fromEntries(scopes.map(r => [r.scope,r.n])), { company: 7, product: 3 });
  for (const a of (await db.query("SELECT storage_name,size,sha256 FROM company_assets")).rows) {
    const bytes = await readFile(path.join(uploads, a.storage_name));
    assert.equal(bytes.length, Number(a.size));
  }
  assert.match(run(batchPath, ["--new-only", "--apply"], false), /New-only import would modify an existing company/);
  assert.equal(await count("companies"), 100);
  const alias = fresh("domain-alias"); alias.website = "https://sub.seraphim-energy.com/";
  alias.source = "https://sub.seraphim-energy.com/about"; alias.logoSource = alias.source;
  alias.products.forEach(p => { p.sourceUrl=alias.source; p.originSourceUrl=alias.source; });
  await custom([fresh("before-conflict"), alias], ["--new-only", "--apply"], false);
  assert.equal(await count("companies"), 100, "Preflight must prevent partial batch insertion");
  const first = batch.companies[0], second = batch.companies[1];
  await db.query("UPDATE companies SET listing_status='managed' WHERE slug=$1", [first.slug]);
  await db.query("UPDATE companies SET profile_archived_at=now() WHERE slug=$1", [second.slug]);
  const preserved = await custom([{ ...first, description: first.description+' Changed' }, { ...second, description: second.description+' Changed' }], ["--apply"]);
  assert.deepEqual(preserved.results.map(r => r.action), ["managed profile preserved", "archived profile preserved"]);
  assert.equal((await db.query("SELECT description FROM companies WHERE slug=$1", [second.slug])).rows[0].description, second.description);
  await custom([second], ["--new-only", "--apply"], false);
  const beforeFiles = (await readdir(path.join(uploads, "curated-logos"))).sort();
  await db.query(`CREATE FUNCTION reject_curated_test_product() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.key='force-failure' THEN RAISE EXCEPTION 'forced test failure'; END IF; RETURN NEW; END $$;
    CREATE TRIGGER curated_test_failure BEFORE INSERT ON company_product_lines FOR EACH ROW EXECUTE FUNCTION reject_curated_test_product()`);
  const lateFailure = fresh("rollback"); lateFailure.products[0].key = "force-failure";
  assert.match(await custom([fresh("before-rollback"), lateFailure], ["--new-only", "--apply"], false), /forced test failure/);
  assert.equal(await count("companies"), 100, "Transaction must roll back every new record");
  assert.deepEqual((await readdir(path.join(uploads, "curated-logos"))).sort(), beforeFiles, "Failed transaction must remove only its new stored logos");
  console.log("PASS: 100-company dry run/import; scoped credentials; local logos; repeat/alias rejection; managed/archive preservation; transactional asset cleanup.");
} finally {
  await db.end();
  await rm(fixture, { force: true });
  await rm(uploads, { recursive: true, force: true });
}
