import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";
import { expect, test } from "@playwright/test";

const companies: string[] = [];
const users: string[] = [];
let db: pg.Pool;

test.beforeAll(async ({ baseURL }) => {
  expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL!).hostname);
  const url = new URL(process.env.DATABASE_URL!);
  expect(["localhost", "127.0.0.1"]).toContain(url.hostname);
  expect(url.pathname).toMatch(/_test$/);
  db = new pg.Pool({ connectionString: url.href });
});
test.beforeEach(async ({ request, page }) => {
  const response = await request.post("/api/auth/register", {
    data: {
      name: "Posting test owner",
      companyName: `Posting Solar ${randomUUID()}`,
      email: `${randomUUID()}@example.test`,
      password: "PostingBrowserTest123!",
    },
  });
  expect(response.status()).toBe(201);
  const session = await response.json();
  companies.push(session.activeCompanyId);
  users.push(session.user.id);
  await db.query("UPDATE users SET email_verified_at=now() WHERE id=$1", [
    session.user.id,
  ]);
  expect(
    (
      await request.post("/api/onboarding/complete", {
        data: { followIds: [] },
      })
    ).ok(),
  ).toBeTruthy();
  await page.context().addCookies((await request.storageState()).cookies);
  await page.goto("/jobs/new");
  await expect(page.locator("#root")).not.toHaveAttribute("inert", "");
  await expect(page.getByLabel("Job title", { exact: true })).toBeVisible();
});
test.afterAll(async () => {
  if (companies.length) {
    await db.query("DELETE FROM jobs WHERE hiring_company_id=ANY($1::uuid[])", [
      companies,
    ]);
    await db.query("DELETE FROM companies WHERE id=ANY($1::uuid[])", [
      companies,
    ]);
  }
  if (users.length)
    await db.query("DELETE FROM users WHERE id=ANY($1::uuid[])", [users]);
  await db?.end();
});

for (const width of [1440, 390]) {
  test(`staged job posting validates, preserves work, reviews and publishes at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    const stages = page.getByRole("navigation", { name: "Job posting steps" });
    const next = page.getByRole("button", {
      name: "Continue to details",
      exact: true,
    });
    await expect(
      page.getByLabel("Type of work", { exact: true }),
    ).not.toBeVisible();
    await next.click();
    await expect(stages.locator('[aria-current="step"]')).toContainText(
      "The work",
    );
    await expect(
      page.getByRole("button", { name: "Publish job", exact: true }),
    ).toHaveCount(0);
    const title = `Commercial crew installation ${randomUUID()}`;
    await page.getByLabel("Job title", { exact: true }).fill(title);
    await page
      .getByLabel("Describe what you need", { exact: true })
      .fill(
        "Install and commission the commercial rooftop array, with documented electrical testing and handover photographs.",
      );
    await page
      .getByLabel("Task to complete", { exact: true })
      .fill("Complete electrical testing and share the results");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await page
      .getByLabel("Add files or photos", { exact: true })
      .setInputFiles({
        name: "rooftop-plan.jpg",
        mimeType: "image/jpeg",
        buffer: await readFile("apps/colabb/public/assets/solar.jpg"),
      });
    await next.click();
    await expect(stages.locator('[aria-current="step"]')).toContainText(
      "Company & timing",
    );
    await expect(
      page.getByLabel("Job title", { exact: true }),
    ).not.toBeVisible();
    await page.getByLabel("Type of work", { exact: true }).selectOption("crew");
    await page.getByRole("button", { name: "Review job", exact: true }).click();
    await expect(stages.locator('[aria-current="step"]')).toContainText(
      "Company & timing",
    );
    await page
      .getByLabel("City or service area", { exact: true })
      .fill("Cleveland, OH");
    await page
      .getByLabel("Matching state or province", { exact: true })
      .selectOption("OH");
    await page
      .getByLabel("How many people do you need?", { exact: true })
      .fill("4");
    await page.getByLabel("Duration quantity", { exact: true }).fill("4");
    await page
      .getByLabel("Duration unit", { exact: true })
      .selectOption("weeks");
    await page
      .getByLabel("When should work start?", { exact: true })
      .selectOption("month");
    await page
      .getByLabel("Budget preference", { exact: true })
      .selectOption("fixed");
    await page.getByRole("button", { name: "Review job", exact: true }).click();
    await expect(
      page.getByLabel("Total budget in USD", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Publish job", exact: true }),
    ).toHaveCount(0);
    await page.getByLabel("Total budget in USD", { exact: true }).fill("25000");
    await page.getByRole("button", { name: "Review job", exact: true }).click();
    const review = page.locator(".aw-posting-review");
    await expect(
      review.getByRole("heading", { name: title, exact: true }),
    ).toBeVisible();
    await expect(review).toContainText("$25,000");
    await expect(review).toContainText(
      "Complete electrical testing and share the results",
    );
    await expect(review).toContainText("rooftop-plan.jpg");
    await page.getByRole("button", { name: "Edit work", exact: true }).click();
    await expect(page.getByLabel("Job title", { exact: true })).toHaveValue(
      title,
    );
    await stages.getByRole("button", { name: "Review", exact: false }).click();
    await expect(review).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBeTruthy();
    await page
      .getByRole("button", { name: "Publish job", exact: true })
      .click();
    await expect(page).toHaveURL(/\/jobs\/[a-f0-9-]{36}\/matches$/);
    const jobId = new URL(page.url()).pathname.split("/")[2];
    const response = await page.request.get(`/api/jobs/${jobId}`);
    expect(response.ok()).toBeTruthy();
    const detail = await response.json();
    expect(detail.job).toMatchObject({
      title,
      status: "open",
      trade: "crew",
      location: "Cleveland, OH",
      people_needed: 4,
      expected_duration: "4 weeks",
      budget_cents: 2500000,
    });
    expect(detail.job.work_checklist).toHaveLength(1);
    expect(detail.files).toHaveLength(1);
    expect(detail.files[0].original_name).toBe("rooftop-plan.jpg");
    await page.getByRole("link", { name: "Open job", exact: true }).click();
    await expect(page.locator(".job-response-caption")).toContainText(
      "Invite companies to quote",
    );
  });
}

test("mobile work filters keep a typed search and can recover from no matches", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("/jobs");
  await expect(page.locator("#root")).not.toHaveAttribute("inert", "");
  const lookup = page.getByLabel("Search jobs", { exact: true });
  const area = page.getByLabel("Search job location");
  const keyword = "unmatched-" + randomUUID();
  await lookup.fill(keyword);
  await area.fill("Cleveland");
  await page.getByRole("button", { name: "Narrow your search" }).click();
  const trade = page.getByRole("radio", {
    name: "Solar installation",
    exact: true,
  });
  await trade.check();
  await expect(trade).toBeChecked();
  await page.getByRole("button", { name: "Show results" }).click();
  await page.getByLabel("Sort jobs").selectOption("budget");
  await expect(lookup).toHaveValue(keyword);
  await expect(area).toHaveValue("Cleveland");
  await page
    .locator(".aw-empty")
    .getByRole("button", { name: "Clear filters" })
    .click();
  await expect(lookup).toHaveValue("");
  await expect(area).toHaveValue("");
  await expect(page.getByLabel("Sort jobs")).toHaveValue("budget");
});

test("an incomplete draft saves from the work step and returns to editing without provider copy", async ({
  page,
}) => {
  const title = `Job draft ${randomUUID()}`;
  await page.getByLabel("Job title", { exact: true }).fill(title);
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page).toHaveURL(/\/jobs\/[a-f0-9-]{36}$/);
  const response = await page.request.get(
    "/api" + new URL(page.url()).pathname,
  );
  expect(response.ok()).toBeTruthy();
  const detail = await response.json();
  expect(detail.job).toMatchObject({ title, status: "draft", description: "" });
  await expect(page.locator(".job-response-caption")).toContainText(
    "Finish your job details and publish",
  );
  await expect(page.locator(".job-response-caption")).not.toContainText(
    "Your approach",
  );
  await page
    .locator(".job-document-actions")
    .getByRole("link", { name: "Continue editing", exact: true })
    .click();
  await expect(page.getByLabel("Job title", { exact: true })).toHaveValue(
    title,
  );
  await page
    .getByRole("button", { name: "Continue to details", exact: true })
    .click();
  await expect(
    page.getByLabel("Describe what you need", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Update job", exact: true }),
  ).toHaveCount(0);
});
