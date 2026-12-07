import { test, expect, request as apiRequest } from "@playwright/test";
import { randomUUID } from "node:crypto";
import pg from "pg";
const database = process.env.DATABASE_URL || "";
test.skip(
  !database || !new URL(database).pathname.endsWith("_test"),
  "Requires the isolated account test database.",
);
test.setTimeout(240000);
for (const size of [
  { width: 1366, height: 768 },
  { width: 390, height: 844 },
]) {
  test(`invitation and team approval flow at ${size.width}px`, async ({
    browser,
    baseURL,
  }) => {
    expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL!).hostname);
    const db = new pg.Pool({ connectionString: database });
    const tag = randomUUID().slice(0, 8);
    const emailDomain = `browser-${tag}.example.test`;
    const users: string[] = [],
      companies: string[] = [];
    const owner = await apiRequest.newContext({ baseURL });
    const recipient = await browser.newContext({ viewport: size });
    const newcomer = await browser.newContext({ viewport: size });
    const reviewer = await browser.newContext({ viewport: size });
    const errors: string[] = [];
    try {
      const created = await owner.post("/api/auth/register", {
        data: {
          name: "Alex Morgan",
          email: `alex@${emailDomain}`,
          password: "Colabb browser test password!",
          companyName: "Bright Solar " + tag,
        },
      });
      expect(created.status()).toBe(201);
      const O = await created.json();
      users.push(O.user.id);
      companies.push(O.activeCompanyId);
      await db.query(
        "UPDATE users SET email_verified_at=now(),onboarding_completed_at=now() WHERE id=$1",
        [O.user.id],
      );
      await db.query(
        "INSERT INTO company_claim_domains(company_id,domain,source_url) VALUES($1,$2,$3)",
        [O.activeCompanyId, emailDomain, "https://" + emailDomain],
      );
      const invite = await owner.post("/api/team/invites", {
        data: { email: `invited@${emailDomain}` },
      });
      expect(invite.status()).toBe(201);
      const invitation = await invite.json();
      const page = await recipient.newPage();
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(new URL(invitation.invitationUrl).pathname);
      await expect(
        page.getByRole("heading", {
          name: `Alex Morgan invited you to join Bright Solar ${tag}.`,
        }),
      ).toBeVisible({ timeout: 30000 });
      await expect(
        page.getByLabel("Create password", { exact: true }),
      ).toBeVisible();
      await expect
        .poll(() =>
          page
            .locator("header img[alt='Colabb']")
            .evaluate(
              (image: HTMLImageElement) =>
                image.complete && image.naturalWidth > 0,
            ),
        )
        .toBe(true);
      await expect(page.getByText("GOOD WORK STARTS TOGETHER")).toHaveCount(0);
      await expect(page.locator("#colabb-startup")).toHaveCount(0);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
      await page.screenshot({
        path: `test-results/team-invite-${size.width}.png`,
        fullPage: true,
      });
      await page
        .getByLabel("Create password", { exact: true })
        .fill("My new Colabb test password!");
      await page
        .getByRole("button", { name: "Create password and join" })
        .click();
      await expect(page).toHaveURL(/\/network$/, { timeout: 30000 });
      const joined = await (await recipient.request.get("/api/session")).json();
      users.push(joined.user.id);
      expect(joined.activeCompanyId).toBe(O.activeCompanyId);
      expect(joined.user.onboarding_completed_at).toBeTruthy();
      const registered = await newcomer.request.post("/api/auth/register", {
        data: {
          name: "Jamie Lee",
          email: `jamie@${emailDomain}`,
          password: "Colabb browser test password!",
          accountType: "individual",
        },
      });
      expect(registered.status()).toBe(201);
      const N = await registered.json();
      users.push(N.user.id);
      await db.query("UPDATE users SET email_verified_at=now() WHERE id=$1", [
        N.user.id,
      ]);
      const onboarding = await newcomer.newPage();
      onboarding.on("pageerror", (e) => errors.push(e.message));
      await onboarding.goto("/providers");
      await expect(
        onboarding.getByRole("heading", { name: "Find your team." }),
      ).toBeVisible({ timeout: 30000 });
      await expect(onboarding.getByText("Companies matching")).toBeVisible({
        timeout: 30000,
      });
      expect(
        await onboarding.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
      await onboarding.screenshot({
        path: `test-results/team-onboarding-${size.width}.png`,
        fullPage: true,
      });
      await onboarding.getByRole("button", { name: "Request to join" }).click();
      await expect(onboarding.getByText("Waiting for approval")).toBeVisible({
        timeout: 30000,
      });
      await expect(
        onboarding.getByRole("heading", { name: "Your pending requests" }),
      ).toBeVisible();
      await onboarding
        .getByRole("button", { name: /Continue on my own/ })
        .click();
      await expect(
        onboarding.getByRole("heading", { name: "Find your team." }),
      ).toHaveCount(0, { timeout: 30000 });
      await reviewer.addCookies((await owner.storageState()).cookies);
      const admin = await reviewer.newPage();
      admin.on("pageerror", (e) => errors.push(e.message));
      await admin.goto("/settings/team");
      await expect(admin.getByText("Jamie Lee", { exact: true })).toBeVisible({
        timeout: 30000,
      });
      await expect(admin.getByText("Loading your team…")).toHaveCount(0, {
        timeout: 30000,
      });
      await admin.screenshot({
        path: `test-results/team-review-${size.width}.png`,
        fullPage: true,
      });
      await admin.getByRole("button", { name: "Approve", exact: true }).click();
      await expect(
        admin.getByText("No requests waiting for approval."),
      ).toBeVisible({ timeout: 30000 });
      await onboarding.goto("/join-company");
      await expect(onboarding.getByText("You’re on this team")).toBeVisible({
        timeout: 30000,
      });
      await onboarding.getByRole("button", { name: "Open team" }).click();
      await expect(onboarding).toHaveURL(/\/network$/, { timeout: 30000 });
      const updated = await (await newcomer.request.get("/api/session")).json();
      expect(updated.activeCompanyId).toBe(O.activeCompanyId);
      expect(updated.companies[0].role).toBe("member");
      expect(errors).toEqual([]);
    } finally {
      await recipient.close();
      await newcomer.close();
      await reviewer.close();
      await owner.dispose();
      await db.query(
        "DELETE FROM team_invites WHERE company_id=ANY($1::uuid[])",
        [companies],
      );
      await db.query("DELETE FROM companies WHERE id=ANY($1::uuid[])", [
        companies,
      ]);
      await db.query("DELETE FROM users WHERE id=ANY($1::uuid[])", [users]);
      await db.query("DELETE FROM email_outbox WHERE recipient LIKE $1", [
        `%@${emailDomain}`,
      ]);
      await db.end();
    }
  });
}
