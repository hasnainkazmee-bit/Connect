import { test, expect } from "@playwright/test";
import { randomUUID, createHash, createDecipheriv } from "node:crypto";
import pg from "pg";
import { openReady } from "./network-fixtures";
const database = process.env.DATABASE_URL || "";
test.skip(
  !database || !new URL(database).pathname.endsWith("_test"),
  "Requires an isolated database",
);
for (const size of [
  { width: 1366, height: 900 },
  { width: 390, height: 844 },
]) {
  test(`company referral dashboard and independent onboarding at ${size.width}px`, async ({
    page,
    browser,
    baseURL,
  }) => {
    test.setTimeout(90000);
    expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL!).hostname);
    const db = new pg.Pool({ connectionString: database });
    const tag = randomUUID().slice(0, 8);
    const users: string[] = [];
    const companies: string[] = [];
    const guest = await browser.newContext({ baseURL, viewport: size });
    const sharedGuest = await browser.newContext({ baseURL, viewport: size });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    try {
      await page.setViewportSize(size);
      const registered = await page.request.post("/api/auth/register", {
        data: {
          name: "Alex Morgan",
          email: `owner@ref-${tag}.example.test`,
          password: "Colabb referral browser test!",
          companyName: "Bright Solar " + tag,
        },
      });
      expect(registered.status()).toBe(201);
      const account = await registered.json();
      users.push(account.user.id);
      companies.push(account.activeCompanyId);
      await db.query(
        "UPDATE users SET email_verified_at=now(),onboarding_completed_at=now() WHERE id=$1",
        [account.user.id],
      );
      await openReady(page, "/invite-to-colabb");
      await expect(
        page.getByRole("heading", {
          name: "Get verified",
        }),
      ).toBeVisible();
      await expect(page.getByText("3 more", { exact: true })).toBeVisible();
      await expect(
        page.getByRole("link", { name: "Invite a teammate instead" }),
      ).toHaveAttribute("href", "/settings/team");
      const shareAddress = page.getByRole("textbox", {
        name: "Your referral link",
      });
      await expect(shareAddress).toHaveValue(
        /\/join-colabb\/[^/]+\/[a-f0-9]{24}$/,
      );
      const shareUrl = await shareAddress.inputValue();
      await page
        .context()
        .grantPermissions(["clipboard-read", "clipboard-write"]);
      await page
        .getByRole("button", { name: "Copy link", exact: true })
        .click();
      await expect(
        page.getByRole("button", { name: "Copied", exact: true }),
      ).toBeVisible();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
        shareUrl,
      );
      const suggested = (
        await db.query(
          "INSERT INTO companies(name,slug,listing_status,website,location) VALUES($1,$2,'unclaimed',$3,'Cleveland, OH') RETURNING id,name",
          [
            "Domain Solar " + tag,
            "domain-solar-" + tag,
            `https://www.new-${tag}.example.test/about`,
          ],
        )
      ).rows[0];
      companies.push(suggested.id);
      await page.getByLabel("First name", { exact: true }).fill("Jamie");
      await page
        .getByLabel("Work email", { exact: true })
        .fill(`jamie@new-${tag}.example.test`);
      const companySelect = page.getByRole("combobox", {
        name: "Do they belong to this company?",
      });
      await expect(companySelect).toBeVisible();
      await expect(page.locator(".referrals-match-identity strong")).toHaveText(
        suggested.name,
      );
      await companySelect.selectOption(suggested.id);
      await page
        .getByLabel("Work email", { exact: true })
        .fill(`jamie-${tag}@gmail.com`);
      await expect(companySelect).toBeHidden();
      await expect(
        page.getByText("No company match yet.", { exact: false }),
      ).toBeVisible();
      await page
        .getByLabel("Work email", { exact: true })
        .fill(`jamie@new-${tag}.example.test`);
      await expect(companySelect).toHaveValue("");
      await companySelect.selectOption("none");
      await expect(
        page.getByText("They’ll choose their company", { exact: true }),
      ).toBeVisible();
      await companySelect.selectOption(suggested.id);
      await page.screenshot({
        path: `test-results/referrals-company-match-${size.width}.png`,
        fullPage: true,
      });
      await page
        .getByRole("button", { name: "Send invitation", exact: true })
        .click();
      await expect(page.locator(".referrals-success")).toContainText(
        "Invitation queued for",
      );
      await expect(page.locator(".referrals-contact strong")).toHaveText(
        "Jamie",
      );
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await expect(page.locator("#colabb-startup")).toBeHidden();
      await page.screenshot({
        path: `test-results/referrals-dashboard-${size.width}.png`,
        fullPage: true,
      });
      const mail = (
        await db.query(
          "SELECT o.payload_encrypted FROM email_outbox o JOIN company_referrals r ON r.id=o.referral_id WHERE r.company_id=$1",
          [account.activeCompanyId],
        )
      ).rows[0];
      const bytes = Buffer.from(mail.payload_encrypted, "base64");
      const decipher = createDecipheriv(
        "aes-256-gcm",
        createHash("sha256").update(process.env.AUTH_TOKEN_SECRET!).digest(),
        bytes.subarray(0, 12),
      );
      decipher.setAuthTag(bytes.subarray(12, 28));
      const message = JSON.parse(
        Buffer.concat([
          decipher.update(bytes.subarray(28)),
          decipher.final(),
        ]).toString(),
      );
      const token = message.text.match(/\/welcome\/([a-f0-9]{64})/)[1];
      const invite = await guest.newPage();
      invite.on("pageerror", (e) => errors.push(e.message));
      await openReady(invite, "/welcome/" + token);
      await expect(
        invite.getByRole("heading", { name: "What’s your company called?" }),
      ).toBeVisible();
      await expect(
        invite.getByText(
          `Alex Morgan from Bright Solar ${tag} invited you to Colabb.`,
          { exact: true },
        ),
      ).toBeVisible();
      await expect(
        invite.getByText(
          "Find your profile to claim it, or create a new one.",
          { exact: false },
        ),
      ).toBeVisible();
      expect(
        await invite.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      if (size.width < 600)
        await expect(
          invite.getByRole("navigation", { name: "Mobile navigation" }),
        ).toBeHidden();
      await expect(invite.locator("#colabb-startup")).toBeHidden();
      const suggestion = invite.locator(".referral-suggested-company");
      await expect(suggestion).toContainText(suggested.name);
      await suggestion
        .getByRole("button", { name: new RegExp(suggested.name) })
        .click();
      await expect(
        invite.getByRole("heading", { name: "Create your account." }),
      ).toBeVisible();
      await invite.getByRole("button", { name: "Change", exact: true }).click();
      await expect(
        invite.getByRole("heading", { name: "What’s your company called?" }),
      ).toBeVisible();
      await invite.screenshot({
        path: `test-results/referrals-welcome-${size.width}.png`,
        fullPage: true,
      });
      await invite
        .getByRole("searchbox", { name: "Company name" })
        .fill("Jamie Solar " + tag);
      await invite
        .getByRole("button", {
          name: "Create “Jamie Solar " + tag + "”",
          exact: true,
        })
        .click();
      await expect(
        invite.getByRole("heading", { name: "Create your account." }),
      ).toBeVisible();
      await invite
        .getByLabel("Your name", { exact: true })
        .fill("Jamie Taylor");
      await invite
        .getByLabel("Create password", { exact: false })
        .fill("My new company password 2026!");
      await invite
        .getByRole("button", { name: "Create account & continue", exact: true })
        .click();
      await expect(invite).toHaveURL(/\/settings\/profile\/overview$/);
      const session = await (await guest.request.get("/api/session")).json();
      users.push(session.user.id);
      expect(session.companies).toHaveLength(1);
      expect(session.activeCompanyId).toBeTruthy();
      companies.push(session.activeCompanyId);
      expect(session.user.email_verified_at).toBeTruthy();
      await page.reload();
      await expect(page.getByText("Setting up", { exact: true })).toBeVisible();
      // Visual states use isolated fixture awards; conversion rules are exercised by API tests.
      await db.query(
        "UPDATE companies SET referral_count=3,referral_tier='verified',referral_visibility_until=now()+interval '30 days' WHERE id=$1",
        [account.activeCompanyId],
      );
      await page.reload();
      await expect(page.getByText("7 more", { exact: true })).toBeVisible();
      await expect(page.locator("#colabb-startup")).toBeHidden();
      await page.screenshot({
        path: `test-results/referrals-earned-${size.width}.png`,
        fullPage: true,
      });
      await openReady(page, "/" + account.companies[0].username);
      await expect(
        page.locator(".company-profile-title .referral-badge"),
      ).toHaveAttribute("aria-label", /Community verified: helped 3/);
      const existingCompany = (
        await db.query(
          "INSERT INTO companies(name,slug,listing_status,location) VALUES($1,$2,'unclaimed','Cleveland, OH') RETURNING id,name",
          ["Shared Solar " + tag, "shared-solar-" + tag],
        )
      ).rows[0];
      companies.push(existingCompany.id);
      await db.query(
        "INSERT INTO company_claim_domains(company_id,domain,source_url) VALUES($1,$2,$3)",
        [
          existingCompany.id,
          "shared-" + tag + ".example.test",
          "https://shared-" + tag + ".example.test",
        ],
      );
      const sharedPage = await sharedGuest.newPage();
      sharedPage.on("pageerror", (e) => errors.push(e.message));
      await openReady(sharedPage, shareUrl);
      await expect(sharedPage).toHaveTitle(
        `Alex Morgan from Bright Solar ${tag} invited you to Colabb`,
      );
      await expect(
        sharedPage.getByText(
          `Alex Morgan from Bright Solar ${tag} invited you to Colabb.`,
          { exact: true },
        ),
      ).toBeVisible();
      await sharedPage.screenshot({
        path: `test-results/referrals-shared-${size.width}.png`,
        fullPage: true,
      });
      await sharedPage
        .getByRole("searchbox", { name: "Company name" })
        .fill(existingCompany.name);
      await sharedPage
        .getByRole("button", {
          name: new RegExp(existingCompany.name + ".*Claim"),
        })
        .click();
      await sharedPage.screenshot({
        path: "test-results/referrals-account-" + size.width + ".png",
        fullPage: true,
      });
      await sharedPage
        .getByLabel("Your name", { exact: true })
        .fill("Sam Shared");
      await sharedPage
        .getByLabel("Work email", { exact: true })
        .fill(`sam@shared-${tag}.example.test`);
      await sharedPage
        .getByLabel("Create password", { exact: false })
        .fill("My shared signup password 2026!");
      await sharedPage
        .getByRole("button", { name: "Create account & continue", exact: true })
        .click();
      await expect(
        sharedPage.getByRole("heading", { name: "Confirm your email." }),
      ).toBeVisible();
      await sharedPage.reload();
      await expect(
        sharedPage.getByRole("heading", { name: "Confirm your email." }),
      ).toBeVisible();
      const sharedSession = await (
        await sharedGuest.request.get("/api/session")
      ).json();
      users.push(sharedSession.user.id);
      expect(sharedSession.user.email_verified_at).toBeNull();
      expect(sharedSession.companies).toHaveLength(0);
      expect(
        (
          await db.query(
            "SELECT source,invited_by FROM company_referrals WHERE accepted_user_id=$1",
            [sharedSession.user.id],
          )
        ).rows[0],
      ).toEqual({ source: "link", invited_by: account.user.id });
      await sharedPage
        .getByRole("button", { name: "Send verification code", exact: true })
        .click();
      await expect(
        sharedPage.getByRole("button", {
          name: "Verify & open profile",
          exact: true,
        }),
      ).toBeEnabled();
      const verificationMail = (
        await db.query(
          "SELECT payload_encrypted FROM email_outbox WHERE recipient=$1 AND referral_id IS NULL ORDER BY created_at DESC LIMIT 1",
          [sharedSession.user.email],
        )
      ).rows[0];
      const verificationBytes = Buffer.from(
        verificationMail.payload_encrypted,
        "base64",
      );
      const verificationCipher = createDecipheriv(
        "aes-256-gcm",
        createHash("sha256").update(process.env.AUTH_TOKEN_SECRET!).digest(),
        verificationBytes.subarray(0, 12),
      );
      verificationCipher.setAuthTag(verificationBytes.subarray(12, 28));
      const verificationCode = Buffer.concat([
        verificationCipher.update(verificationBytes.subarray(28)),
        verificationCipher.final(),
      ])
        .toString()
        .match(/\b\d{6}\b/)![0];
      await sharedPage
        .getByLabel("Verification code", { exact: true })
        .fill(verificationCode);
      await sharedPage
        .getByRole("button", { name: "Verify & open profile", exact: true })
        .click();
      await expect(sharedPage).toHaveURL(/\/settings\/profile\/overview$/);
      const claimed = await (
        await sharedGuest.request.get("/api/session")
      ).json();
      expect(claimed.activeCompanyId).toBe(existingCompany.id);
      expect(claimed.companies[0].role).toBe("owner");
      await openReady(sharedPage, shareUrl);
      await expect(sharedPage).toHaveURL(/\/settings\/profile\/overview$/);
      await openReady(page, "/network");
      const visibleEntry = page
        .getByRole("link", {
          name: "Get verified",
        })
        .filter({ visible: true });
      await expect(visibleEntry).toHaveCount(1);
      await expect(visibleEntry).toBeInViewport();
      await page.screenshot({
        path: "test-results/referrals-entry-" + size.width + ".png",
        fullPage: true,
      });
      await page.emulateMedia({ reducedMotion: "reduce" });
      expect(
        await visibleEntry
          .locator("svg")
          .first()
          .evaluate((node) => getComputedStyle(node).animationName),
      ).toBe("none");
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await db.query(
        "UPDATE companies SET referral_count=10,referral_tier='platinum',referral_visibility_until=now()+interval '90 days' WHERE id=$1",
        [account.activeCompanyId],
      );
      await openReady(page, "/invite-to-colabb");
      await expect(
        page.getByText("Platinum unlocked. Keep growing your network."),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "Your visibility", exact: true }),
      ).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await expect(page.locator("#colabb-startup")).toBeHidden();
      await page.screenshot({
        path: `test-results/referrals-platinum-${size.width}.png`,
        fullPage: true,
      });
      expect(errors).toEqual([]);
    } finally {
      await guest.close();
      await sharedGuest.close();
      await db.query(
        "DELETE FROM company_referrals WHERE company_id=ANY($1::uuid[])",
        [companies],
      );
      await db.query("DELETE FROM companies WHERE id=ANY($1::uuid[])", [
        companies,
      ]);
      await db.query("DELETE FROM users WHERE id=ANY($1::uuid[])", [users]);
      await db.end();
    }
  });
}

test("Platinum directory priority respects completeness, filters and expiry", async ({
  request,
  baseURL,
}) => {
  expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL!).hostname);
  const db = new pg.Pool({ connectionString: database });
  const marker = "ReferralRank-" + randomUUID().slice(0, 8);
  const ids: string[] = [];
  let user: string | undefined;
  try {
    user = (
      await db.query(
        "INSERT INTO users(name,email,password_hash) VALUES('Ranking test',$1,'not-a-password') RETURNING id",
        [marker + "@example.test"],
      )
    ).rows[0].id;
    for (const name of ["A Ordinary", "Z Platinum", "B More complete"]) {
      const row = (
        await db.query(
          "INSERT INTO companies(name,slug,type,description,services,service_areas,location,website) VALUES($1,$2,'Installer',$3,ARRAY['Solar installation'],ARRAY['Ohio'],'Cleveland, OH','https://example.test') RETURNING id",
          [
            marker + " " + name,
            marker.toLowerCase() + "-" + ids.length,
            "Solar installation and maintenance for Ohio homes and businesses.",
          ],
        )
      ).rows[0];
      ids.push(row.id);
      await db.query(
        "INSERT INTO memberships(user_id,company_id,role) VALUES($1,$2,'owner')",
        [user, row.id],
      );
    }
    await db.query(
      "UPDATE companies SET logo_url='/assets/solar.jpg' WHERE id=$1",
      [ids[2]],
    );
    await db.query(
      "UPDATE companies SET referral_tier='platinum',referral_count=10,referral_visibility_until=now()+interval '90 days' WHERE id=$1",
      [ids[1]],
    );
    await db.query(
      "INSERT INTO company_referral_awards(company_id,tier,visibility_until) VALUES($1,'platinum',now()+interval '90 days')",
      [ids[1]],
    );
    const order = async (extra = "") => {
      const response = await request.get(
        "/api/jobs/providers?q=" + marker + "&sample=false" + extra,
      );
      expect(response.status()).toBe(200);
      return (await response.json()).providers.map((c: { id: string }) => c.id);
    };
    expect(await order()).toEqual([ids[2], ids[1], ids[0]]);
    expect(await order("&kind=Manufacturer")).toEqual([]);
    await db.query(
      "UPDATE company_referral_awards SET visibility_until=now()-interval '1 second' WHERE company_id=$1",
      [ids[1]],
    );
    expect(await order()).toEqual([ids[2], ids[0], ids[1]]);
    expect(
      (
        await db.query("SELECT referral_tier FROM companies WHERE id=$1", [
          ids[1],
        ])
      ).rows[0].referral_tier,
    ).toBe("platinum");
  } finally {
    await db.query("DELETE FROM companies WHERE id=ANY($1::uuid[])", [ids]);
    if (user) await db.query("DELETE FROM users WHERE id=$1", [user]);
    await db.end();
  }
});
