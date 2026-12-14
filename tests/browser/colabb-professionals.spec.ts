import { expect, test } from "@playwright/test";
import { createDecipheriv, createHash, randomUUID } from "node:crypto";
import pg from "pg";

test("a new individual can publish personally and share a public profile without a company", async ({
  page,
  baseURL,
  browser,
}, testInfo) => {
  expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL!).hostname);
  const database = new URL(process.env.DATABASE_URL!);
  expect(database.pathname).toMatch(/_test$/);
  const email = `person-${randomUUID()}@example.test`;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/signup");
  await expect(page.locator("#colabb-startup")).toHaveCount(0);
  await expect(
    page.getByLabel("Join or create a company after signup"),
  ).not.toBeChecked();
  await page.getByLabel("Your name").fill("Sana Solar");
  await page.getByLabel("Email address").fill(email);
  await page.locator("input[name=password]").fill("NetworkBrowserTest123!");
  const registered = page.waitForResponse(
    (r) => r.url().endsWith("/api/auth/register"),
    { timeout: 8000 },
  );
  await page
    .getByRole("button", { name: "Create account", exact: true })
    .click();
  const registration = await registered;
  expect(registration.status()).toEqual(201);
  const session = await registration.json();
  expect(session.user.account_type).toEqual("individual");
  expect(session.activeCompanyId).toBeFalsy();
  const db = new pg.Pool({ connectionString: database.href });
  try {
    if (session.verificationRequired !== false && session.challengeId) {
      const { rows } = await db.query(
        "SELECT payload_encrypted FROM email_outbox WHERE recipient=$1 ORDER BY created_at DESC LIMIT 1",
        [email],
      );
      const payload = Buffer.from(rows[0].payload_encrypted, "base64");
      const key = createHash("sha256")
        .update(process.env.AUTH_TOKEN_SECRET!)
        .digest();
      const decrypt = createDecipheriv(
        "aes-256-gcm",
        key,
        payload.subarray(0, 12),
      );
      decrypt.setAuthTag(payload.subarray(12, 28));
      const code = Buffer.concat([
        decrypt.update(payload.subarray(28)),
        decrypt.final(),
      ])
        .toString()
        .match(/\b\d{6}\b/)![0];
      await page.getByLabel("Verification code").fill(code);
      await page.getByRole("button", { name: "Verify email" }).click();
    } else {
      await db.query("UPDATE users SET email_verified_at=now() WHERE id=$1", [
        session.user.id,
      ]);
    }
    await expect(
      page.getByRole("button", { name: "Professionals", exact: true }),
    ).toBeVisible();
  } finally {
    await db.end();
  }
  await page.goto("about:blank");
  const reads: string[] = [];
  page.on("request", (request) => reads.push(new URL(request.url()).pathname));
  await page.goto("/network#professionals");
  await expect(
    page.getByRole("button", { name: "Professionals", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await expect(page.locator("#colabb-startup")).toHaveCount(0);
  await expect(page.locator(".nw-feed-stream .nw-loading")).toHaveCount(0);
  for (const path of [
    "/api/session",
    "/api/network-v2/bootstrap",
    "/api/network-v2/posts",
  ]) {
    expect(
      reads.filter((p) => p === path),
      path,
    ).toHaveLength(1);
  }
  await page.screenshot({ path: testInfo.outputPath("professionals.png") });
  await page.getByRole("button", { name: "Share a personal post" }).click();
  await expect(page.locator(".nw-compose-identity strong")).toHaveText("Sana Solar");
  await expect(page.locator(".nw-compose-identity small")).toHaveCount(0);
  const text = "Field notes from our installation " + randomUUID();
  await page.locator("#network-compose-body").fill(text);
  await page.screenshot({ path: testInfo.outputPath("compose.png") });
  const submit = page
    .locator(".nw-compose-footer")
    .getByRole("button", { name: "Post", exact: true });
  await expect(submit).toBeInViewport({ ratio: 1 });
  expect(
    await submit.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      return el.contains(
        document.elementFromPoint(rect.left + rect.width / 2, rect.bottom - 2),
      );
    }),
  ).toBe(true);
  await submit.click();
  const post = page.locator(".nw-post").filter({ hasText: text });
  await expect(post.locator(".nw-author")).toHaveText("Sana Solar");
  await expect(page).toHaveURL(/\/network\/posts\/[a-f0-9-]+$/);
  const shareUrl = page.url();
  const profile = await post.locator(".nw-author").getAttribute("href");
  expect(profile).toMatch(/^\/people\/sana_solar(_[a-f0-9]+)?$/);
  await page.goto("/network");
  await expect(
    page.getByRole("button", { name: "Business", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await expect(post).toHaveCount(0);
  await page
    .getByRole("button", { name: "Professionals", exact: true })
    .click();
  await expect(post).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("personal-post.png") });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  const guest = await browser.newPage({ baseURL });
  try {
    await guest.goto(shareUrl);
    await expect(
      guest.locator(".nw-post").filter({ hasText: text }),
    ).toBeVisible();
    await guest.locator(".nw-author").first().click();
    await expect(guest.locator(".member-updates")).toContainText(text);
    await expect(guest.locator(".member-handle")).toHaveText(
      "@" + profile!.split("/").pop(),
    );
    await guest.screenshot({ path: testInfo.outputPath("public-profile.png") });
  } finally {
    await guest.close();
  }
});
