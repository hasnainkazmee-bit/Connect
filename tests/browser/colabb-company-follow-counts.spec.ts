import { randomUUID } from "node:crypto";
import pg from "pg";
import { expect, test } from "@playwright/test";
import { fixture, openReady } from "./network-fixtures";

test("Company profiles show accurate counts and refresh after following", async ({
  page,
  request,
  baseURL,
}) => {
  const f = await fixture(request, baseURL!);
  const db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const target = randomUUID(),
      source = randomUUID();
    const memberOne = randomUUID(),
      memberTwo = randomUUID(),
      person = randomUUID();
    await db.query(
      `INSERT INTO companies(id,slug,name,listing_status) VALUES
      ($1::uuid,$1::uuid::text,'Profile counts supplier','unclaimed'),
      ($2::uuid,$2::uuid::text,'Profile counts team','managed')`,
      [target, source],
    );
    await db.query(
      `INSERT INTO users(id,name,email,password_hash,email_verified_at)
      SELECT id,'Profile counts member',id::text||'@example.test','unused-test-password',now()
      FROM unnest($1::uuid[]) id`,
      [[memberOne, memberTwo, person]],
    );
    await db.query(
      `INSERT INTO memberships(user_id,company_id,role)
      VALUES($1,$3,'owner'),($2,$3,'member')`,
      [memberOne, memberTwo, source],
    );
    await db.query(
      `INSERT INTO network_follows(user_id,company_id,followed_company_id)
      VALUES($1,$3,$4),($2,$3,$4)`,
      [memberOne, memberTwo, source, target],
    );
    await db.query(
      "INSERT INTO individual_follows(user_id,company_id) VALUES($1,$2)",
      [person, target],
    );
    // Public totals count a company once, regardless of how many teammates follow.
    const counts = async (id: string) =>
      (await fetch(`${baseURL}/api/companies/${id}/social`)).json();
    expect(await counts(target)).toEqual({ followers: 2, following: 0 });
    expect(await counts(source)).toEqual({ followers: 0, following: 1 });
    await page.context().addCookies((await request.storageState()).cookies);
    await page.setViewportSize({ width: 1366, height: 844 });
    await openReady(page, `/${target}`);
    const stats = page.locator(".company-profile-social-counts");
    await expect(stats).toHaveText(/2 followers\s*0 following/);
    await page
      .locator(".company-profile-actions")
      .getByRole("button", { name: "Follow", exact: true })
      .click();
    await expect(stats).toHaveText(/3 followers\s*0 following/);
    expect(await counts(f.company)).toEqual({ followers: 0, following: 1 });
    await page.screenshot({
      path: ".research/stabilization-20261208/company-counts-desktop.png",
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(stats).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBeTruthy();
    await page.screenshot({
      path: ".research/stabilization-20261208/company-counts-phone.png",
    });
    await page
      .locator(".company-profile-actions")
      .getByRole("button", { name: "Following", exact: true })
      .click();
    await expect(stats).toHaveText(/2 followers\s*0 following/);
    expect(await counts(f.company)).toEqual({ followers: 0, following: 0 });
    await db.query(
      "DELETE FROM memberships WHERE user_id=$1 AND company_id=$2",
      [memberOne, source],
    );
    expect(await counts(target)).toEqual({ followers: 2, following: 0 });
    await db.query("INSERT INTO blocks(blocker_id,blocked_id) VALUES($1,$2)", [
      source,
      target,
    ]);
    expect(await counts(target)).toEqual({ followers: 1, following: 0 });
    expect(await counts(source)).toEqual({ followers: 0, following: 0 });
    await db.query("DELETE FROM blocks WHERE blocker_id=$1 AND blocked_id=$2", [
      source,
      target,
    ]);
    await db.query(
      "UPDATE companies SET profile_archived_at=now() WHERE id=$1",
      [source],
    );
    expect(await counts(target)).toEqual({ followers: 1, following: 0 });
    expect(
      (await fetch(`${baseURL}/api/companies/${source}/social`)).status,
    ).toBe(404);
    await db.query(
      "UPDATE companies SET profile_archived_at=NULL,is_demo=true WHERE id=$1",
      [source],
    );
    expect(await counts(target)).toEqual({ followers: 1, following: 0 });
    await db.query("UPDATE companies SET is_demo=false WHERE id=$1", [source]);
    await db.query(
      "DELETE FROM memberships WHERE user_id=$1 AND company_id=$2",
      [memberTwo, source],
    );
    expect(await counts(target)).toEqual({ followers: 1, following: 0 });
  } finally {
    await db.end();
  }
});
