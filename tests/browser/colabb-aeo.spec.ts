import { test, expect } from "@playwright/test";
import { solarGuides } from "../../apps/api/src/shared/solar-guides";

test("public guides have matching HTML, schema and Markdown without JavaScript", async ({
  browser,
  request,
  baseURL,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  try {
    for (const guide of solarGuides) {
      const path = "/guides/" + guide.slug;
      const response = await page.goto(baseURL + path);
      expect(response?.status()).toBe(200);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        guide.title,
      );
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
        "href",
        baseURL + path,
      );
      const nodes = JSON.parse(
        (await page
          .locator('script[type="application/ld+json"]')
          .textContent()) || "{}",
      )["@graph"];
      const article = nodes.find((n: any) => n["@type"] === "Article");
      const webPage = nodes.find((n: any) => n["@type"] === "WebPage");
      expect(article.mainEntityOfPage["@id"]).toBe(webPage["@id"]);
      expect(webPage.mainEntity["@id"]).toBe(article["@id"]);
      expect(article.dateModified).toBe(guide.modified);
      expect(article.author["@id"]).toBe(baseURL + "/#organization");
      const markdown = await request.get(path + ".md");
      expect(markdown.status()).toBe(200);
      expect(markdown.headers()["content-type"]).toContain("text/markdown");
      expect(markdown.headers().link).toContain(
        `<${baseURL}${path}>; rel="canonical"`,
      );
      expect(markdown.headers()["x-robots-tag"]).toBe("noindex");
      const text = await markdown.text();
      expect(text).toContain(guide.summary);
      for (const section of guide.sections) {
        await expect(
          page.getByRole("heading", { name: section.title, exact: true }),
        ).toBeVisible();
        for (const paragraph of section.paragraphs) {
          expect(text).toContain(paragraph);
          expect(article.articleBody).toContain(paragraph);
        }
      }
    }
  } finally {
    await context.close();
  }
});

test("AI discovery points to public content and does not create duplicate indexable pages", async ({
  request,
  baseURL,
}) => {
  const index = await request.get("/llms.txt");
  expect(index.status()).toBe(200);
  const text = await index.text();
  expect(text).toContain(baseURL + "/network/feed.xml");
  expect(text).not.toContain("connect.sunhubapp.com");
  expect(text).not.toContain("/api/");
  for (const path of [
    "/guides/missing",
    "/guides/missing.md",
    "/guides/solar-job-or-rfp/private.md",
  ])
    expect((await request.get(path)).status(), path).toBe(404);
  const filtered = await request.get(
    "/guides/solar-job-or-rfp?company=private",
  );
  expect(filtered.headers()["x-robots-tag"]).toContain("noindex");
  const map = await (await request.get("/sitemap.xml")).text();
  for (const g of solarGuides)
    expect(map).toContain(
      `<loc>${baseURL}/guides/${g.slug}</loc><lastmod>${g.modified}</lastmod>`,
    );
  expect(map).not.toContain(".md</loc>");
  expect(map).not.toContain("llms.txt</loc>");
  const robots = await (await request.get("/robots.txt")).text();
  expect(robots).toContain("Content-Signal: ai-input=yes");
  expect(robots).toContain("Allow: /network/feed.xml$");
  expect(robots).toContain("Disallow: /network/communities/*/manage");
  expect(robots.match(/User-agent:/g)).toHaveLength(1); // shared restrictions, no broad AI-only bypass
});

test("guides work on desktop and mobile, including metadata after client navigation", async ({
  page,
  baseURL,
}) => {
  for (const width of [1366, 390]) {
    await page.setViewportSize({ width, height: 850 });
    await page.goto("/guides");
    await page
      .getByRole("link", { name: solarGuides[0].title, exact: true })
      .click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      solarGuides[0].title,
    );
    await expect(
      page.locator('link[rel="alternate"][type="text/markdown"]'),
    ).toHaveAttribute(
      "href",
      baseURL + "/guides/" + solarGuides[0].slug + ".md",
    );
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    const heading = await page.locator(".seo-guide-page h1").boundingBox();
    const contents = await page.locator(".seo-guide-layout").boundingBox();
    expect(heading!.y + heading!.height).toBeLessThan(contents!.y);
    if (width > 1000) expect(heading!.width).toBeGreaterThan(600);
    await page.getByRole("link", { name: "Guides", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText(
      "Find your next company",
    );
    await expect(page.locator('link[type="text/markdown"]')).toHaveCount(0);
  }
});
