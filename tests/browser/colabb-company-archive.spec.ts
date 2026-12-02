import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import pg from "pg";

const companyId = randomUUID();
const userId = randomUUID();
const postId = randomUUID();
const slug = `archive-test-${companyId.slice(0, 8)}`;
let db: pg.Pool;

test.beforeAll(async ({ baseURL }) => {
  expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL!).hostname);
  const url = new URL(process.env.DATABASE_URL!);
  expect(url.pathname).toMatch(/_test$/);
  db = new pg.Pool({ connectionString: url.href });
  await db.query(
    "INSERT INTO companies(id,slug,username,name,type,description,location,listing_status) VALUES($1,$2,$2,$3,'Installer','Commercial solar installation and electrical commissioning for rooftop systems in Ohio.','Cleveland, OH','managed')",
    [companyId, slug, `Archive Test ${slug}`],
  );
  await db.query(
    "INSERT INTO users(id,email,name,password_hash) VALUES($1,$2,'Archive test owner','not-a-login')",
    [userId, `${slug}@example.test`],
  );
  await db.query(
    "INSERT INTO memberships(user_id,company_id,role) VALUES($1,$2,'owner')",
    [userId, companyId],
  );
  await db.query(
    "INSERT INTO posts(id,company_id,author_id,body) VALUES($1,$2,$3,'Preserved historical update')",
    [postId, companyId, userId],
  );
});

test.afterAll(async () => {
  await db?.query("DELETE FROM posts WHERE id=$1", [postId]);
  await db?.query("DELETE FROM memberships WHERE company_id=$1", [companyId]);
  await db?.query("DELETE FROM companies WHERE id=$1", [companyId]);
  await db?.query("DELETE FROM users WHERE id=$1", [userId]);
  await db?.end();
});

test("archiving removes public discovery while preserving linked records", async ({
  request,
}) => {
  const before = await request.get(`/api/companies?q=${slug}`);
  expect((await before.json()).total).toBe(1);
  await db.query("UPDATE companies SET profile_archived_at=now() WHERE id=$1", [
    companyId,
  ]);

  expect((await (await request.get(`/api/companies?q=${slug}`)).json()).total).toBe(0);
  expect((await request.get(`/api/companies/${slug}`)).status()).toBe(404);
  expect((await request.get(`/${slug}`)).status()).toBe(404);
  expect(await (await request.get("/sitemap.xml")).text()).not.toContain(slug);

  const { rows } = await db.query(
    "SELECT (SELECT count(*)::int FROM memberships WHERE company_id=$1) AS memberships,(SELECT count(*)::int FROM posts WHERE company_id=$1) AS posts",
    [companyId],
  );
  expect(rows[0]).toEqual({ memberships: 1, posts: 1 });
});
