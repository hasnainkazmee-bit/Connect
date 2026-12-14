import { expect, test } from "@playwright/test";
import pg from "pg";
import { fixture } from "./network-fixtures";

const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
};

test.describe("Colabb document startup", () => {
  let first: Awaited<ReturnType<typeof fixture>>;
  test.beforeAll(async ({ baseURL, request }) => {
    expect(["localhost", "127.0.0.1", "[::1]"]).toContain(new URL(baseURL!).hostname);
    first = await fixture(request, baseURL!);
    const member = await request.get("/network");
    expect(await member.text()).not.toContain('id="public-feed-data"');
  });

  for (const width of [1440, 390, 320]) {
    test(`shows a working public feed before downloading the app and opens the ready page at ${width}px`, async ({ page }, info) => {
      await page.setViewportSize({ width, height: width > 600 ? 1000 : 844 });
      const bundle = deferred();
      const extraReads: string[] = [];
      page.on("request", request => {
        if (/\/api\/network-v2\/(bootstrap|posts)(?:\?|$)/.test(request.url())) extraReads.push(request.url());
      });
      await page.route(/\/assets\/.*\.(?:js|css)(?:\?|$)/, async (route) => {
        await bundle.promise;
        await route.continue();
      });
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      const response = await page.goto("/", { waitUntil: "commit" });
      expect(response!.headers()["content-security-policy"]).toMatch(/script-src 'self' 'nonce-/);
      await expect(page.locator("#colabb-startup")).toBeVisible();
      await expect(page.locator("#root")).toHaveAttribute("inert", "");
      expect(response!.request().redirectedFrom()).toBeNull();
      expect(response!.headers()["cache-control"]).toContain("no-store");
      const card = page.locator(".first-post").first();
      await expect(card).toBeVisible();
      await expect(card).toContainText(first.companyName);
      await expect(card.locator(".first-logo img")).toBeVisible();
      await expect(card.locator("time")).not.toBeEmpty();
      const timestamp = await card.locator("time").textContent();
      await expect(card.locator(".first-caption")).toHaveAttribute("href", new RegExp("/posts/" + first.post.id + "$"));
      await expect(page.locator(".first-auth a").last()).toHaveAttribute("href", "/signin");
      await expect.poll(() => page.evaluate(() => performance.getEntriesByName("first-contentful-paint").length)).toBeGreaterThan(0);
      const initial = (await card.boundingBox())!;
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: info.outputPath(`startup-${width}.png`), animations: "disabled" });
      bundle.resolve();
      await expect(page.locator("#colabb-startup")).toHaveCount(0);
      await expect(page.getByRole("main", { name: "Network content", exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
      await expect(page.locator("#root")).not.toHaveAttribute("inert", "");
      const post = page.locator(".nw-feed-stream .nw-post").first();
      await expect(post).toContainText(first.companyName);
      await expect(post.locator(".nw-post-author time")).toHaveText(timestamp!);
      const actual = (await post.boundingBox())!;
      for (const key of ["width", "x", "y"] as const)
        expect(Math.abs(initial[key] - actual[key])).toBeLessThan(3);
      expect(extraReads).toEqual([]);
      expect(errors).toEqual([]);
      await page.screenshot({ path: info.outputPath(`ready-${width}.png`), animations: "disabled" });
      // A normal refresh uses the same readiness handoff, without a minimum display time.
      await page.reload();
      await expect(page.locator("#colabb-startup")).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
    });
  }

  test("keeps a direct Professionals link separate from the business preview", async ({ page }) => {
    const bundle = deferred();
    await page.route(/\/assets\/.*\.js(?:\?|$)/, async route => {
      await bundle.promise;
      await route.continue();
    });
    const response = page.waitForResponse(r => r.url().includes("posts?limit=20&feed=professionals"));
    await page.goto("/network#professionals", { waitUntil: "commit" });
    expect((await response).ok()).toBe(true);
    await expect(page.locator(".first-post").first()).toBeHidden();
    bundle.resolve();
    await expect(page.locator("#colabb-startup")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Professionals", exact: true })).toHaveAttribute("aria-current", "page");
    await expect(page.locator(".nw-feed-stream")).not.toContainText(first.companyName);
  });

  test("waits for the session but opens the shell while providers load, and respects reduced motion", async ({ page }, info) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    const unrelated: string[] = [];
    page.on("request", request => {
      if (/\/assets\/(?:jobs-|job-inbox-|company-inbox-|profile-editor-page-)/.test(request.url())) unrelated.push(request.url());
    });
    const session = deferred(), providers = deferred(), providerRequested = deferred();
    await page.route("**/api/session", async (route) => { await session.promise; await route.continue(); });
    await page.route(/\/api\/jobs\/providers(?:\?|$)/, async (route) => {
      providerRequested.resolve();
      await providers.promise;
      await route.continue();
    });
    await page.goto("/providers");
    await expect(page.locator("#colabb-startup")).toBeVisible();
    await expect(page.locator(".colabb-startup-placeholder")).toBeAttached();
    expect(await page.locator("#colabb-startup .colabb-startup-left").evaluate((el) => getComputedStyle(el).animationName)).toBe("none");
    expect(await page.locator("#colabb-startup").evaluate((el) => getComputedStyle(el).transitionDuration)).toBe("0s");
    await page.screenshot({ path: info.outputPath("session-delayed-reduced-motion.png") });
    session.resolve();
    await providerRequested.promise;
    await expect(page.locator("#colabb-startup")).toHaveCount(0);
    await expect(page.locator("#root")).not.toHaveAttribute("inert", "");
    await expect(page.getByRole("searchbox", { name: "Company or service" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
    providers.resolve();
    await expect(page.locator("#colabb-startup")).toHaveCount(0);
    await expect(page.locator(".cd-company").first()).toBeVisible();
    expect(unrelated).toEqual([]);
    await expect(page.locator("#root")).not.toHaveAttribute("inert", "");
  });

  test("recovers an interrupted app download without refreshing the page", async ({ page }) => {
    const runtimeErrors: string[] = [];
    page.on("pageerror", error => runtimeErrors.push(error.message));
    page.on("console", message => {
      if (message.type() === "error" && /React|Invalid hook|removeChild/.test(message.text())) runtimeErrors.push(message.text());
    });
    const html = await (await page.request.get("/")).text();
    const entry = html.match(/<script type="module"[^>]*src="([^"]+)"/)?.[1];
    expect(entry).toBeTruthy();
    let attempts = 0;
    // Lazy route chunks can also be named index-*. Only count attempts for the
    // actual document entry, including its cache-busting recovery query.
    await page.route(url => url.pathname === entry, async (route) => {
      attempts++;
      if (attempts === 1) await route.abort("failed");
      else await route.continue();
    });
    await page.goto("/");
    await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
    expect(attempts).toBe(2);
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(page.locator("#colabb-startup")).toHaveCount(0);
    await expect(page.getByRole("main", { name: "Network content", exact: true })).toBeVisible();
    await page.getByRole("banner").getByRole("link", { name: "Companies", exact: true }).click();
    await expect(page.getByRole("searchbox", { name: "Company or service" })).toBeVisible();
    expect(attempts).toBe(2);
    expect(runtimeErrors).toEqual([]);
  });

  test("a failed bundle restores the public page and an actionable recovery link", async ({ page }) => {
    await page.route(/\/assets\/.*\.js(?:\?|$)/, (route) => route.abort("failed"));
    await page.goto("/");
    await expect(page.getByRole("alert")).toContainText("The connection was interrupted.");
    await expect(page.getByRole("link", { name: "Try again" })).toHaveAttribute("href", "");
    await expect(page.locator("#colabb-startup")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Colabb — the solar industry network", exact: true })).toBeVisible();
    await expect(page.locator("#root")).not.toHaveAttribute("inert", "");
  });

  test("a stalled bundle reveals public content after the recovery deadline and can finish later", async ({ page, baseURL }) => {
    // Never show an anonymous projection to a visitor with a possible session.
    await page.context().addCookies([{ name: "connect_session", value: "a".repeat(64), url: baseURL! }]);
    const bundle = deferred();
    // Session and feed requests now run alongside the app download. Observe
    // them before navigation so an already complete response is not missed.
    const early = ["/api/session", "/api/network-v2/bootstrap", "/api/network-v2/posts"].map(
      path => page.waitForResponse(response => new URL(response.url()).pathname === path),
    );
    await page.clock.install();
    await page.route(/\/assets\/.*\.js(?:\?|$)/, async (route) => { await bundle.promise; await route.continue(); });
    await page.goto("/", { waitUntil: "commit" });
    await expect(page.locator("#colabb-startup")).toBeVisible();
    await expect(page.locator("#root")).toHaveAttribute("inert", "");
    await page.clock.runFor(12250);
    await expect(page.locator("#colabb-startup")).toBeHidden();
    await expect(page.getByRole("heading", { name: "Colabb — the solar industry network", exact: true })).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(page.getByText("Still connecting… This page will open automatically.")).toBeVisible();
    expect((await Promise.all(early)).every(response => response.ok())).toBe(true);
    bundle.resolve();
    await page.clock.resume();
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(page.getByText("Still connecting… This page will open automatically.")).toHaveCount(0);
    await expect(page.locator("#root")).not.toHaveAttribute("inert", "");
  });

  test("an interrupted startup preserves React ownership and can recover when the session arrives", async ({ page }) => {
    const session = deferred();
    await page.route("**/api/session", async (route) => { await session.promise; await route.continue(); });
    await page.goto("/");
    await expect(page.locator(".colabb-startup-placeholder")).toBeAttached();
    const preserved = await page.evaluate(() => {
      const placeholder = document.querySelector(".colabb-startup-placeholder");
      // Unrelated browser/extension errors must not dismiss the startup screen.
      dispatchEvent(new ErrorEvent("error", { filename: "chrome-extension://example/content.js", message: "Unrelated failure" }));
      const stillOpening = !document.querySelector("#colabb-startup")?.classList.contains("is-leaving");
      (window as typeof window & { colabbStartup: { fail(): void } }).colabbStartup.fail();
      return stillOpening && document.querySelector(".colabb-startup-placeholder") === placeholder;
    });
    expect(preserved).toBe(true);
    await expect(page.locator("#root .colabb-startup-recovery")).toHaveCount(0);
    await expect(page.getByRole("alert")).toBeVisible();
    await expect(page.locator("#colabb-startup")).toHaveCount(0);
    session.resolve();
    await expect(page.getByRole("main", { name: "Network content", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
  });

  test("anonymous HTML escapes captions and drops archived posts and their covers on the next visit", async ({ page }) => {
    const url = new URL(process.env.DATABASE_URL!);
    expect(["localhost", "127.0.0.1"]).toContain(url.hostname);
    expect(url.pathname).toMatch(/_test$/);
    const db = new pg.Pool({ connectionString: url.href });
    const file = first.post.files[0].id;
    const original = first.post.body;
    const caption = 'Panel testing $& </script><i id="caption-injection">extra</i>';
    try {
      await db.query("UPDATE network_posts SET body=$2 WHERE id=$1", [first.post.id, caption]);
      expect((await page.request.get("/api/network-v2/files/" + file + "?width=640")).ok()).toBe(true);
      const html = await (await page.request.get("/network")).text();
      expect(html).toContain("data:image/webp;base64,");
      expect(html).not.toContain('<i id="caption-injection">');
      const data = html.match(/id="public-feed-data">([^<]+)<\/script>/)![1];
      expect(JSON.parse(data).posts.items[0].body).toBe(caption);
      await db.query("UPDATE companies SET profile_archived_at=now() WHERE id=$1", [first.company]);
      const removed = await (await page.request.get("/network")).text();
      expect(removed).not.toContain(first.post.id);
      expect(removed).not.toContain(file);
      expect(removed).not.toContain("caption-injection");
    } finally {
      await db.query("UPDATE companies SET profile_archived_at=NULL WHERE id=$1", [first.company]);
      await db.query("UPDATE network_posts SET body=$2 WHERE id=$1", [first.post.id, original]);
      await db.end();
    }
  });

  test("loads offscreen pictures only when scrolled into the opening feed", async ({ page, request, baseURL }) => {
    await fixture(request, baseURL!);
    await page.setViewportSize({ width: 390, height: 600 });
    const bundle = deferred();
    await page.route(/\/assets\/.*\.js(?:\?|$)/, async route => {
      await bundle.promise;
      await route.continue();
    });
    try {
      await page.goto("/network", { waitUntil: "commit" });
      const images = page.locator(".first-media img");
      await expect(images.first()).toHaveAttribute("src", /width=640/);
      const next = images.nth(1);
      await expect(next).not.toBeInViewport();
      await expect(next).toHaveAttribute("data-feed-src", /width=640/);
      await expect(next).not.toHaveAttribute("src");
      await next.scrollIntoViewIfNeeded();
      await expect(next).toHaveAttribute("src", /width=640/);
      await expect.poll(() => next.evaluate(img => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    } finally {
      bundle.resolve();
    }
    await expect(page.locator("#colabb-startup")).toHaveCount(0);
    await expect.poll(() => page.locator(".nw-content").evaluate(el => el.scrollTop)).toBeGreaterThan(0);
  });

  test("public content remains usable without JavaScript and Connect has no Colabb startup", async ({ browser, baseURL, request }) => {
    const context = await browser.newContext({ javaScriptEnabled: false, baseURL });
    const page = await context.newPage();
    try {
      await page.goto("/");
      await expect(page.locator("#colabb-startup")).toBeHidden();
      await expect(page.getByRole("heading", { name: "Colabb — the solar industry network", exact: true })).toBeVisible();
      await expect(page.getByRole("link", { name: "Post a job", exact: true }).first()).toBeVisible();
    } finally { await context.close(); }
    const connect = await request.get("/_interface/connect");
    expect(connect.ok()).toBe(true);
    expect(await connect.text()).not.toContain('id="colabb-startup"');
  });
});
