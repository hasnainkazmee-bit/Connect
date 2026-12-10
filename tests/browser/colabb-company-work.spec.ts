import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";
import { fixture, openReady } from "./network-fixtures";

test("project publication is atomic, keeps independent threads, and groups progress in the feed", async ({
  request,
  browser,
  baseURL,
}) => {
  const f = await fixture(request, baseURL!);
  const create = (data: object) =>
    request.post("/api/network-v2/posts", {
      data: {
        client_id: randomUUID(),
        kind: "post",
        title: "Warehouse solar",
        body: "A commercial rooftop installation in Cleveland, from design through commissioning.",
        file_ids: [],
        media_format: "4:5",
        project_details: { start_date: "2026-12-01", end_date: "2027-02-01" },
        ...data,
      },
    });
  expect((await create({ media_format: "1.91:1" })).status()).toBe(400);
  expect(
    (
      await create({
        project_details: { start_date: "2026-12-03", end_date: "2026-12-01" },
      })
    ).status(),
  ).toBe(400);
  expect(
    (await create({ project_details: { start_date: "2026-02-30" } })).status(),
  ).toBe(400);
  expect((await create({ community_id: f.community.id })).status()).toBe(400);
  const client = randomUUID();
  const response = await create({ client_id: client });
  expect(response.ok(), await response.text()).toBeTruthy();
  const original = (await response.json()).post;
  expect(original.project_origin).toBe(true);
  const replay = (await (await create({ client_id: client })).json()).post;
  expect(replay.id).toBe(original.id);
  const update = await create({
    project_details: undefined,
    project_id: original.project_id,
    title: "",
    body: "Racking is installed. Modules arrive next week.",
    media_format: "1:1",
  });
  expect(update.ok(), await update.text()).toBeTruthy();
  const latest = (await update.json()).post;
  expect(latest.media_format).toBe("4:5");
  expect(latest.project_origin).toBe(false);
  const feed = (
    await (
      await request.get(`/api/network-v2/posts?company_id=${f.company}`)
    ).json()
  ).items;
  expect(
    feed
      .filter((p: any) => p.project_id === original.project_id)
      .map((p: any) => p.id),
  ).toEqual([latest.id]);
  const history = (
    await (
      await request.get(
        `/api/network-v2/posts?project_id=${original.project_id}`,
      )
    ).json()
  ).items;
  expect(history.map((p: any) => p.id)).toEqual([latest.id, original.id]);
  expect(
    (
      await request.post(`/api/network-v2/posts/${latest.id}/comments`, {
        data: { client_id: randomUUID(), body: "Great progress." },
      })
    ).ok(),
  ).toBeTruthy();
  expect(
    (await (await request.get(`/api/network-v2/posts/${original.id}`)).json())
      .post.comment_count,
  ).toBe(0);
  expect(
    (await (await request.get(`/api/network-v2/posts/${latest.id}`)).json())
      .post.comment_count,
  ).toBe(1);
  const guest = await browser.newContext({ baseURL });
  const outsider = await browser.newContext({ baseURL });
  try {
    const work = await guest.request.get(
      `/api/network-v2/work/${original.project_id}?company=${original.company.slug}`,
    );
    expect(work.ok()).toBeTruthy();
    expect((await work.json()).project.can_update).toBe(false);
    expect(
      (
        await guest.request.get(
          `/api/network-v2/work/${original.project_id}?company=wrong-company`,
        )
      ).status(),
    ).toBe(404);
    expect(
      (
        await guest.request.post("/api/network-v2/posts", {
          data: {
            client_id: randomUUID(),
            project_id: original.project_id,
            body: "Unauthenticated update",
          },
        })
      ).status(),
    ).toBe(401);
    await fixture(outsider.request, baseURL!);
    expect(
      (
        await outsider.request.post("/api/network-v2/posts", {
          data: {
            client_id: randomUUID(),
            kind: "post",
            project_id: original.project_id,
            body: "Wrong company",
            file_ids: [],
            media_format: "4:5",
          },
        })
      ).status(),
    ).toBe(404);
    const db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
    try {
      await db.query("UPDATE network_posts SET status='removed' WHERE id=$1", [
        original.id,
      ]);
      expect(
        (
          await guest.request.get(`/api/network-v2/work/${original.project_id}`)
        ).status(),
      ).toBe(404);
      expect(
        (
          await guest.request.get(`/api/network-v2/posts/${latest.id}`)
        ).status(),
      ).toBe(404);
      expect(
        (
          await (
            await guest.request.get(
              `/api/network-v2/posts?project_id=${original.project_id}`,
            )
          ).json()
        ).items,
      ).toEqual([]);
      expect(
        (
          await create({
            project_details: undefined,
            project_id: original.project_id,
          })
        ).status(),
      ).toBe(404);
      const profile = await guest.request.get(
        `/api/companies/${original.company.slug}`,
      );
      expect(profile.ok()).toBeTruthy();
      expect(
        (await profile.json()).projects.some(
          (p: any) => p.id === original.project_id,
        ),
      ).toBe(false);
    } finally {
      await db.query(
        "UPDATE network_posts SET status='published' WHERE id=$1",
        [original.id],
      );
      await db.end();
    }
    expect(
      (
        await request.delete(
          `/api/companies/current/portfolio/${original.project_id}`,
        )
      ).ok(),
    ).toBeTruthy();
    expect(
      (
        await guest.request.get(`/api/network-v2/work/${original.project_id}`)
      ).status(),
    ).toBe(404);
    expect(
      (await guest.request.get(`/api/network-v2/posts/${latest.id}`)).status(),
    ).toBe(404);
  } finally {
    await guest.close();
    await outsider.close();
  }
});

for (const width of [1366, 390])
  test(`company grids, simple project composer and progress work at ${width}px`, async ({
    page,
    browser,
    baseURL,
  }) => {
    test.setTimeout(120000);
    await page.setViewportSize({ width, height: 900 });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const f = await fixture(page.request, baseURL!);
    const videoUpload = await page.request.post(
      "/api/network-v2/files?name=progress.webm",
      {
        headers: { "content-type": "video/webm" },
        data: await readFile("tests/fixtures/clip.webm"),
      },
    );
    expect(videoUpload.ok(), await videoUpload.text()).toBeTruthy();
    const video = (await videoUpload.json()).file;
    expect(
      (
        await page.request.post("/api/network-v2/posts", {
          data: {
            client_id: randomUUID(),
            kind: "post",
            body: "A video from our latest installation.",
            file_ids: [video.id],
            media_format: "4:5",
          },
        })
      ).ok(),
    ).toBeTruthy();
    await openReady(page, `/${f.post.company.slug}#posts`);
    const tabs = page.getByRole("navigation", {
      name: "Company profile sections",
    });
    for (const name of [
      "Posts",
      "About",
      "Services",
      "Projects",
      "Credentials",
      "Reviews",
      "Team",
    ])
      await expect(
        tabs.getByRole("link", { name: new RegExp(`^${name}`) }),
      ).toBeVisible();
    await expect(page.locator("#posts .company-media-grid")).toBeVisible();
    expect(
      await page
        .locator("#posts .company-media-grid")
        .evaluate(
          (el) => getComputedStyle(el).gridTemplateColumns.split(" ").length,
        ),
    ).toBe(3);
    await page.locator("#posts .company-grid-tile").first().click();
    await expect(
      page.getByRole("dialog", { name: "Company post" }),
    ).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/${f.post.company.slug}#posts$`));
    await page.getByRole("button", { name: "Close post", exact: true }).click();
    await page.getByRole("button", { name: "Videos", exact: true }).click();
    await expect(page.locator("#posts .company-grid-tile")).toHaveCount(1);
    await expect
      .poll(() =>
        page
          .locator("#posts .company-grid-tile img")
          .evaluate(
            (img: HTMLImageElement) => img.complete && img.naturalWidth > 0,
          ),
      )
      .toBe(true);
    await expect(page.locator("#posts video")).toHaveCount(0);
    await page.getByRole("button", { name: "Work", exact: true }).click();
    await page
      .getByRole("button", { name: "Add project", exact: true })
      .click();
    await page.getByLabel("Project title").fill("Cleveland rooftop solar");
    await page
      .getByPlaceholder("Describe your project…")
      .fill(
        "Installing solar for a local business. We’ll share progress from the first panels to commissioning.",
      );
    await page.getByRole("button", { name: /Add dates/ }).click();
    await page.getByLabel("Start date", { exact: true }).fill("2026-12-11");
    await page.getByLabel("End date", { exact: true }).fill("2027-01-20");
    await page
      .locator(".nw-media-dropzone input")
      .setInputFiles("apps/colabb/public/assets/solar.jpg");
    await expect(
      page.locator(".nw-compose-media-frame img").first(),
    ).toBeVisible();
    await page.getByRole("button", { name: "1:1", exact: true }).click();
    await page.getByRole("button", { name: /Project dates/ }).click();
    await page.screenshot({
      path: `test-results/work-composer-${width}.png`,
      fullPage: true,
    });
    const published = page.waitForResponse(
      (r) =>
        r.url().endsWith("/api/network-v2/posts") &&
        r.request().method() === "POST",
    );
    await page
      .getByRole("button", { name: "Post project", exact: true })
      .click();
    const response = await published;
    expect(response.ok(), await response.text()).toBeTruthy();
    const original = (await response.json()).post;
    await expect(page).toHaveURL(
      new RegExp(`/projects/${original.project_id}$`),
    );
    await expect(
      page
        .getByRole("heading", { name: "Cleveland rooftop solar", exact: true })
        .first(),
    ).toBeVisible();
    await page.getByRole("button", { name: "Add update", exact: true }).click();
    await expect(page.getByLabel("Project title")).toHaveCount(0);
    await page
      .getByPlaceholder("What’s new on this project?")
      .fill("Installation complete. Commissioning is next.");
    await page
      .getByRole("button", { name: "Post update", exact: true })
      .click();
    await expect(page).toHaveURL(
      new RegExp(`/projects/${original.project_id}$`),
    );
    await expect(page.locator(".work-timeline-entry")).toHaveCount(2);
    await expect(page.locator(".work-timeline-entry").first()).toContainText(
      "Installation complete",
    );
    await page.screenshot({
      path: `test-results/work-detail-${width}.png`,
      fullPage: true,
    });
    await openReady(page, `/${f.post.company.slug}#posts`);
    await expect(page.locator("#posts .company-grid-tile")).toHaveCount(3);
    await page.getByRole("button", { name: "Work", exact: true }).click();
    await expect(page.locator("#posts .work-grid-tile")).toHaveCount(1);
    await expect
      .poll(() =>
        page
          .locator("#posts .work-grid-tile img")
          .evaluate(
            (img: HTMLImageElement) => img.complete && img.naturalWidth > 0,
          ),
      )
      .toBe(true);
    await page.screenshot({
      path: `test-results/work-grid-${width}.png`,
      fullPage: true,
    });
    const guest = await browser.newContext({
      baseURL,
      viewport: { width, height: 900 },
    });
    try {
      const visitor = await guest.newPage();
      await openReady(visitor, `/${f.post.company.slug}#team`);
      await expect(visitor.locator("#team")).toContainText("Network Owner");
      await visitor.goto("/network");
      const card = visitor
        .getByRole("region", {
          name: "Project progress: Cleveland rooftop solar",
        })
        .filter({
          has: visitor.getByRole("link", { name: f.companyName, exact: true }),
        });
      await expect(card).toContainText("Installation complete");
      await card
        .getByRole("button", { name: "Earlier update", exact: true })
        .click();
      await expect(card).toContainText("Original brief");
      await expect(card).toContainText("Installing solar for a local business");
      await visitor.screenshot({
        path: `test-results/work-feed-${width}.png`,
        fullPage: true,
      });
      expect(
        await visitor.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    } finally {
      await guest.close();
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    expect(errors).toEqual([]);
  });
