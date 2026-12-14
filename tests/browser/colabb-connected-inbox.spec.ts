import { createHash, randomBytes, randomUUID } from "node:crypto";
import pg from "pg";
import { expect, test } from "@playwright/test";

test("One inbox searches historical company messages and job threads without exposing another company", async ({
  page,
  request,
  baseURL,
}) => {
  expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL!).hostname);
  const url = new URL(process.env.DATABASE_URL!);
  expect(url.pathname).toMatch(/_test$/);
  const db = new pg.Pool({ connectionString: url.href });
  const users: string[] = [],
    companies: string[] = [],
    jobs: string[] = [];
  async function actor(name: string) {
    const slug = "connected-" + randomUUID().slice(0, 8);
    const user = (
      await db.query(
        "INSERT INTO users(email,name,password_hash,email_verified_at,onboarding_completed_at) VALUES($1,$2,'test',now(),now()) RETURNING id",
        [slug + "@example.test", name],
      )
    ).rows[0].id;
    users.push(user);
    const company = (
      await db.query(
        "INSERT INTO companies(slug,username,name,listing_status) VALUES($1,$1,$2,'managed') RETURNING id",
        [slug, name],
      )
    ).rows[0].id;
    companies.push(company);
    await db.query(
      "INSERT INTO memberships(user_id,company_id,role) VALUES($1,$2,'owner')",
      [user, company],
    );
    const token = randomBytes(32).toString("hex");
    await db.query(
      "INSERT INTO sessions(token_hash,user_id,company_id,expires_at) VALUES($1,$2,$3,now()+interval '1 hour')",
      [createHash("sha256").update(token).digest("hex"), user, company],
    );
    return { user, company, token, name };
  }
  try {
    const owner = await actor("Connected inbox owner"),
      supplier = await actor("Module supplier"),
      outsider = await actor("Unrelated company");
    const pair = [owner.company, supplier.company].sort();
    const connection = (
      await db.query(
        "INSERT INTO connections(company_a,company_b) VALUES($1,$2) RETURNING id",
        pair,
      )
    ).rows[0].id;
    await db.query(
      "INSERT INTO messages(connection_id,sender_company_id,author_id,body) VALUES($1,$2,$3,'The archived needle appears in this older message.'),($1,$2,$3,'Latest delivery update')",
      [connection, supplier.company, supplier.user],
    );
    const created = await request.post("/api/jobs", {
      headers: { cookie: `connect_session=${owner.token}` },
      data: {
        title: "Warehouse commissioning",
        description:
          "Commission the commercial rooftop installation and supply the handover documents.",
        trade: "installation",
        location: "Cleveland, OH",
      },
    });
    expect(created.status()).toBe(201);
    const job = (await created.json()).id;
    jobs.push(job);
    const sent = await request.post(`/api/jobs/${job}/messages`, {
      headers: { cookie: `connect_session=${supplier.token}` },
      data: {
        body: "The commissioning schedule is ready.",
        providerId: supplier.company,
        clientId: randomUUID(),
      },
    });
    expect(sent.status()).toBe(201);
    await page
      .context()
      .addCookies([
        { name: "connect_session", value: owner.token, url: baseURL! },
      ]);
    await page.goto("/inbox");
    await expect(page.locator(".inbox-unified-row")).toHaveCount(2);
    for (const width of [1366, 390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      await page.screenshot({
        path: test.info().outputPath(`unified-inbox-${width}.png`),
      });
    }
    await page.getByRole("link", { name: "New conversation" }).click();
    await expect(page.getByLabel("Find a company to message")).toBeFocused();
    await page
      .getByRole("link", { name: "Back to inbox", exact: true })
      .click();
    await page.getByLabel("Conversation type").selectOption("job");
    await page.getByRole("button", { name: "Requests", exact: true }).click();
    await expect(
      page.getByText("No message requests", { exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Show all conversations" }).click();
    await expect(page.locator(".inbox-unified-row")).toHaveCount(2);
    await page.getByLabel("Search all conversations").fill("archived needle");
    await expect(page.locator(".inbox-unified-row")).toHaveCount(1);
    await expect(page.locator(".inbox-unified-row")).toContainText(
      "Latest delivery update",
    );
    await page.getByLabel("Search all conversations").fill("commissioning");
    await expect(page.locator(".inbox-unified-row")).toHaveCount(1);
    await expect(page.locator(".inbox-unified-row")).toContainText(
      "Warehouse commissioning",
    );
    const hidden = await request.get("/api/network?q=archived", {
      headers: { cookie: `connect_session=${outsider.token}` },
    });
    expect((await hidden.json()).connections).toEqual([]);
    // A failed source must not hide the other, healthy conversation list.
    await page.route("**/api/jobs/inbox?*", (route) =>
      route.fulfill({ status: 503, json: { error: "Test outage" } }),
    );
    await page.getByLabel("Search all conversations").fill("");
    await expect(page.getByRole("alert")).toContainText("Some conversations");
    await expect(page.locator(".inbox-unified-row")).toHaveCount(1);
    await expect(
      page
        .locator(".inbox-unified-row")
        .filter({ hasText: "Company conversation" }),
    ).toHaveCount(1);
  } finally {
    await db.query("DELETE FROM jobs WHERE id=ANY($1::uuid[])", [jobs]);
    await db.query(
      "DELETE FROM messages WHERE connection_id IN(SELECT id FROM connections WHERE company_a=ANY($1::uuid[]) OR company_b=ANY($1::uuid[]))",
      [companies],
    );
    await db.query(
      "DELETE FROM conversation_reads WHERE company_id=ANY($1::uuid[])",
      [companies],
    );
    await db.query(
      "DELETE FROM connections WHERE company_a=ANY($1::uuid[]) OR company_b=ANY($1::uuid[])",
      [companies],
    );
    await db.query(
      "DELETE FROM notifications WHERE company_id=ANY($1::uuid[]) OR related_company_id=ANY($1::uuid[])",
      [companies],
    );
    await db.query("DELETE FROM companies WHERE id=ANY($1::uuid[])", [
      companies,
    ]);
    await db.query("DELETE FROM users WHERE id=ANY($1::uuid[])", [users]);
    await db.end();
  }
});
