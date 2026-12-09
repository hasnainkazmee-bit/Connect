import { randomUUID } from "node:crypto";
import pg from "pg";
import { expect, test } from "@playwright/test";
import { fixture, openReady } from "./network-fixtures";

test("Company recommendations respect feed exposure, persistent feedback and directory follows", async ({
  page,
  request,
  baseURL,
}) => {
  const f = await fixture(request, baseURL!);
  const db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  try {
    await db.query(
      "UPDATE companies SET type='Installer',services=ARRAY['Solar installation','Battery storage'],service_areas=ARRAY['Ohio'] WHERE id=$1",
      [f.company],
    );
    for (let i = 0; i < 8; i++) {
      const suffix = randomUUID();
      await db.query(
        `INSERT INTO companies(slug,name,type,description,services,service_areas,location,logo_url,listing_status)
        VALUES($1,$2,'Distributor','Battery storage and equipment supply for commercial solar projects.',ARRAY['Battery storage','Equipment supply'],ARRAY['Ohio'],'Columbus, OH',$3,'unclaimed')`,
        [
          suffix,
          `Discovery supplier ${i} ${suffix.slice(0, 4)}`,
          "/assets/demo-logos/demo-westline-electrical-solar.svg",
        ],
      );
    }
    for (let i = 0; i < 7; i++) {
      expect(
        (
          await request.post("/api/network-v2/posts", {
            data: {
              client_id: randomUUID(),
              kind: "post",
              body: `Project update ${i}: installation and commissioning progress from the team.`,
              file_ids: [],
              comments_open: true,
            },
          })
        ).ok(),
      ).toBeTruthy();
    }
    await page.context().addCookies((await request.storageState()).cookies);
    await page.setViewportSize({ width: 1366, height: 844 });
    await openReady(page, "/network");
    const module = page.getByRole("region", { name: "Recommended companies" });
    await expect(module).toHaveCount(1);
    const position = await module.evaluate(
      (el) =>
        [...el.parentElement!.children]
          .slice(0, [...el.parentElement!.children].indexOf(el))
          .filter((n) => n.classList.contains("nw-post")).length,
    );
    expect(position).toBeGreaterThanOrEqual(4);
    expect(position).toBeLessThanOrEqual(8);
    expect(
      await module.evaluate((el) =>
        Number.parseFloat(getComputedStyle(el).marginBottom),
      ),
    ).toBeGreaterThanOrEqual(16);
    const exposures = async () =>
      Number(
        (
          await db.query(
            "SELECT count(*) FROM network_recommendation_events WHERE company_id=$1 AND kind='impression'",
            [f.company],
          )
        ).rows[0].count,
      );
    expect(await exposures()).toBe(0);
    await module.scrollIntoViewIfNeeded();
    await expect.poll(exposures).toBe(1);
    expect(
      (
        await db.query(
          "SELECT theme FROM network_recommendation_events WHERE company_id=$1 AND kind='impression'",
          [f.company],
        )
      ).rows[0].theme,
    ).toBe("battery");
    const cardCount = await module.locator(".nw-recommend-card").count();
    expect(cardCount).toBeGreaterThanOrEqual(5);
    expect(cardCount).toBeLessThanOrEqual(8);
    await expect(module.getByRole("heading")).toHaveText(
      "Battery storage suppliers serving Ohio",
    );
    await expect(module.locator("header p, footer")).toHaveCount(0);
    expect((await module.boundingBox())!.height).toBeLessThan(400);
    const viewed = async () =>
      Number(
        (
          await db.query(
            "SELECT count(DISTINCT company) FROM network_recommendation_events,unnest(company_ids) company WHERE company_id=$1 AND kind='card_view'",
            [f.company],
          )
        ).rows[0].count,
      );
    await expect.poll(viewed).toBe(2);
    const carousel = module.locator(".nw-recommend-cards");
    await module
      .getByRole("button", { name: "Next companies", exact: true })
      .click();
    await expect
      .poll(() => carousel.evaluate((el) => el.scrollLeft))
      .toBeGreaterThan(100);
    await expect.poll(viewed).toBeGreaterThan(2);
    expect(await exposures()).toBe(1);
    await carousel.evaluate((el) =>
      el.scrollTo({ left: 0, behavior: "instant" }),
    );
    const first = module.locator(".nw-recommend-card").first();
    const firstName = await first.locator("strong").innerText();
    const profileHref = await first
      .locator(".nw-recommend-identity")
      .getAttribute("href");
    await first
      .getByRole("button", { name: `Follow ${firstName}`, exact: true })
      .click();
    await expect(
      first.getByRole("button", {
        name: `Following ${firstName}`,
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      page
        .locator(".nw-context .nw-suggestion strong")
        .filter({ hasText: firstName }),
    ).toHaveCount(0);
    const second = module.locator(".nw-recommend-card").nth(1);
    const secondName = await second.locator("strong").innerText();
    const secondId = await second.getAttribute("data-company-id");
    // One successful follow keeps the other visible suggestion in place.
    await page.waitForTimeout(700);
    expect(await carousel.evaluate((el) => el.scrollLeft)).toBeLessThan(2);
    await page.route(`**/companies/${secondId}/follow`, async (route) => {
      await route.fulfill({
        status: 503,
        json: { error: "Please try again." },
      });
    });
    await second
      .getByRole("button", { name: `Follow ${secondName}`, exact: true })
      .click();
    await expect(module.getByRole("alert")).toBeVisible();
    await page.waitForTimeout(700);
    expect(await carousel.evaluate((el) => el.scrollLeft)).toBeLessThan(2);
    await page.unroute(`**/companies/${secondId}/follow`);
    await second
      .getByRole("button", { name: `Follow ${secondName}`, exact: true })
      .click();
    await expect(
      second.getByRole("button", {
        name: `Following ${secondName}`,
        exact: true,
      }),
    ).toBeVisible();
    // Completing the pair automatically reveals the next pair, with no arrow click.
    await expect(module.locator(".nw-recommend-navigation > span")).toHaveText(
      `3–4 of ${cardCount}`,
    );
    const third = module.locator(".nw-recommend-card").nth(2);
    const thirdName = await third.locator("strong").innerText();
    await third
      .getByRole("button", {
        name: `Not interested in ${thirdName}`,
        exact: true,
      })
      .click();
    await expect(
      module.locator("strong").filter({ hasText: thirdName }),
    ).toHaveCount(0);
    await page.screenshot({
      path: ".research/stabilization-20261208/recommendations-desktop.png",
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await module.scrollIntoViewIfNeeded();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBeTruthy();
    expect(
      await module.evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBeTruthy();
    expect(
      await carousel.evaluate((el) => el.scrollWidth > el.clientWidth),
    ).toBeTruthy();
    await carousel.evaluate((el) =>
      el.scrollTo({ left: 0, behavior: "instant" }),
    );
    // Resizing or returning to followed cards does not trigger another advance.
    await page.waitForTimeout(700);
    expect(await carousel.evaluate((el) => el.scrollLeft)).toBeLessThan(2);
    const box = (await carousel.boundingBox())!;
    const touch = await page.context().newCDPSession(page);
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: box.x + box.width - 20, y: box.y + 100 }],
    });
    for (let i = 1; i <= 6; i++)
      await touch.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [
          {
            x: box.x + box.width - 20 - ((box.width - 50) * i) / 6,
            y: box.y + 100,
          },
        ],
      });
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await expect
      .poll(() => carousel.evaluate((el) => el.scrollLeft))
      .toBeGreaterThan(100);
    await touch.detach();
    await expect
      .poll(() =>
        carousel.evaluate((el) => {
          const viewport = el.getBoundingClientRect();
          return [...el.children].some((child) => {
            const rect = child.getBoundingClientRect();
            return (
              Math.min(rect.right, viewport.right) -
                Math.max(rect.left, viewport.left) >=
              rect.width - 2
            );
          });
        }),
      )
      .toBe(true);
    const phoneCard = module.locator(".nw-recommend-card").nth(2);
    await phoneCard.scrollIntoViewIfNeeded();
    const phoneName = await phoneCard.locator("strong").innerText();
    const phoneStart = await carousel.evaluate((el) => el.scrollLeft);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await phoneCard
      .getByRole("button", { name: `Follow ${phoneName}`, exact: true })
      .click();
    await expect
      .poll(() => carousel.evaluate((el) => el.scrollLeft))
      .toBeGreaterThan(phoneStart + 100);
    await page.screenshot({
      path: ".research/stabilization-20261208/recommendations-phone.png",
    });
    await carousel.evaluate((el) =>
      el.scrollTo({ left: el.scrollWidth, behavior: "instant" }),
    );
    const last = module.locator(".nw-recommend-card").last();
    const lastName = await last.locator("strong").innerText();
    const end = await carousel.evaluate((el) => el.scrollLeft);
    await last
      .getByRole("button", { name: `Follow ${lastName}`, exact: true })
      .click();
    await expect(
      last.getByRole("button", { name: `Following ${lastName}`, exact: true }),
    ).toBeVisible();
    await page.waitForTimeout(700);
    expect(await carousel.evaluate((el) => el.scrollLeft)).toBeCloseTo(end, 0);
    await expect(
      module.getByRole("button", { name: "Next companies", exact: true }),
    ).toBeDisabled();
    await page.reload();
    await expect(page.locator(".nw-post").first()).toBeVisible();
    await expect(module).toHaveCount(0);
    const bootstrap = await (
      await request.get("/api/network-v2/bootstrap")
    ).json();
    expect(bootstrap.recommendation_policy.eligible).toBe(false);
    expect(
      bootstrap.suggested_companies.some(
        (c: { name: string }) => c.name === thirdName,
      ),
    ).toBe(false);
    await openReady(page, profileHref!);
    await expect(
      page
        .locator(".company-profile-actions")
        .getByRole("button", { name: "Following", exact: true }),
    ).toBeVisible();
  } finally {
    await db.end();
  }
});

test("Network loads more posts on scroll, retries once asked and cancels stale tabs", async ({
  page,
  request,
  baseURL,
}) => {
  const f = await fixture(request, baseURL!);
  const db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  try {
    await db.query(
      `INSERT INTO network_posts(client_id,request_hash,author_id,company_id,kind,body)
      SELECT gen_random_uuid(),'infinite-scroll-test',author_id,company_id,'post','Scroll project update '||n
      FROM network_posts CROSS JOIN generate_series(1,42) n WHERE id=$1`,
      [f.post.id],
    );
  } finally {
    await db.end();
  }
  await page.context().addCookies((await request.storageState()).cookies);
  await page.setViewportSize({ width: 1366, height: 844 });
  let cursorRequests = 0;
  let failNext = true;
  await page.route("**/api/network-v2/posts?*", async (route) => {
    if (!new URL(route.request().url()).searchParams.has("cursor"))
      return route.continue();
    cursorRequests++;
    if (failNext) {
      failNext = false;
      return route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ error: "Temporary test interruption" }),
      });
    }
    return route.continue();
  });
  await openReady(page, "/network");
  await page.getByRole("button", { name: "Following", exact: true }).click();
  await expect(page.locator(".nw-post")).toHaveCount(20);
  await page.locator(".nw-feed-sentinel").scrollIntoViewIfNeeded();
  await expect(
    page.locator(".nw-feed-stream").getByRole("alert"),
  ).toBeVisible();
  expect(cursorRequests).toBe(1);
  await expect(page.locator(".nw-post")).toHaveCount(20);
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(page.locator(".nw-post")).toHaveCount(40);
  await page.locator(".nw-feed-sentinel").scrollIntoViewIfNeeded();
  await expect(page.locator(".nw-post")).toHaveCount(43);
  await expect(page.locator(".nw-feed-end")).toHaveText(
    "You’re all caught up.",
  );
  expect(cursorRequests).toBe(3);
  const bodies = await page.locator(".nw-post .nw-post-body").allTextContents();
  expect(bodies).toHaveLength(43);
  expect(new Set(bodies).size).toBe(bodies.length);
  expect(
    await page.getByRole("region", { name: "Recommended companies" }).count(),
  ).toBeLessThanOrEqual(1);

  // An obsolete Discover response must not append to a newer Following feed.
  let release!: () => void;
  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  let captured!: () => void;
  const intercepted = new Promise<void>((resolve) => {
    captured = resolve;
  });
  await page.route("**/api/network-v2/posts?limit=20", async (route) => {
    captured();
    await hold;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        items: [
          { ...f.post, id: randomUUID(), body: "OBSOLETE DISCOVER RESPONSE" },
        ],
        next_cursor: null,
      }),
    });
  });
  await page.getByRole("button", { name: "Discover", exact: true }).click();
  await intercepted;
  await page.getByRole("button", { name: "Following", exact: true }).click();
  release();
  await expect(page.locator(".nw-post")).toHaveCount(20);
  await expect(page.getByText("OBSOLETE DISCOVER RESPONSE")).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator(".nw-feed-sentinel").scrollIntoViewIfNeeded();
  await expect(page.locator(".nw-post")).toHaveCount(40);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
});
