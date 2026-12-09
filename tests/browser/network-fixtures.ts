import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";
import { expect, type APIRequestContext, type Page } from "@playwright/test";

export async function expectHomeNavigation(page: Page, active = true) {
  const width = page.viewportSize()!.width;
  const navigation = page.getByRole("navigation", {
    name: width > 1000 ? "Main navigation" : "Mobile navigation",
    exact: true,
  });
  const home = navigation.getByRole("link", { name: "Home", exact: true });
  await expect(home).toBeVisible();
  await expect(home).toHaveAttribute("href", "/network");
  if (active) await expect(home).toHaveAttribute("aria-current", "page");
  else await expect(home).not.toHaveAttribute("aria-current", "page");
  await expect(home).toHaveText("");
  await expect(home.locator("svg")).toBeVisible();
  await expect(
    home.locator(active ? ".colabb-home-solid" : ".colabb-home-outline"),
  ).toBeVisible();
  await expect(
    home.locator(active ? ".colabb-home-outline" : ".colabb-home-solid"),
  ).toBeHidden();
  expect(
    await navigation
      .getByRole("link")
      .evaluateAll((links) =>
        links.map(
          (link) => link.getAttribute("aria-label") || link.textContent?.trim(),
        ),
      ),
  ).toEqual(["Jobs", "My jobs", "Home", "Companies", "Inbox"]);
  await expect(
    navigation.getByRole("link", { name: "Network", exact: true }),
  ).toHaveCount(0);
  const bounds = (await home.boundingBox())!;
  expect(Math.abs(bounds.x + bounds.width / 2 - width / 2)).toBeLessThan(2);
  expect(bounds.width).toBeGreaterThanOrEqual(44);
  expect(bounds.height).toBeGreaterThanOrEqual(44);
  return navigation;
}

export async function fixture(request: APIRequestContext, baseURL: string) {
  expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL).hostname);
  const dbURL = new URL(process.env.DATABASE_URL!);
  expect(dbURL.pathname).toMatch(/_test$/);
  const suffix = randomUUID(),
    companyName = "Network browser " + suffix;
  const register = await request.post("/api/auth/register", {
    data: {
      name: "Network Owner",
      companyName,
      email: `${suffix}@example.test`,
      password: "NetworkBrowserTest123!",
    },
  });
  expect(register.status()).toBe(201);
  const { user, activeCompanyId } = await register.json();
  const db = new pg.Pool({ connectionString: dbURL.href });
  try {
    await db.query("UPDATE users SET email_verified_at=now() WHERE id=$1", [
      user.id,
    ]);
    await db.query(
      "UPDATE companies SET description=$2,website=$3,location=$4,logo_url=$5 WHERE id=$1",
      [
        activeCompanyId,
        "A solar installation company sharing practical project experience with other companies on Colabb.",
        "https://example.test",
        "Cleveland, OH",
        "/assets/solar.jpg",
      ],
    );
  } finally {
    await db.end();
  }
  expect(
    (
      await request.post("/api/onboarding/complete", {
        data: { followIds: [] },
      })
    ).ok(),
  ).toBeTruthy();
  const image = await request.post("/api/network-v2/files?name=roof.jpg", {
    headers: { "content-type": "image/jpeg" },
    data: await readFile("apps/colabb/public/assets/solar.jpg"),
  });
  expect(image.ok()).toBeTruthy();
  const { file } = await image.json();
  const post = await request.post("/api/network-v2/posts", {
    data: {
      client_id: randomUUID(),
      kind: "post",
      body: "A rooftop installation, from planning to the final checks.",
      file_ids: [file.id],
      media_format: "1.91:1",
      comments_open: true,
    },
  });
  expect(post.ok()).toBeTruthy();
  const community = await request.post("/api/network-v2/communities", {
    data: {
      name: "Working together " + suffix,
      description: "A place to share practical installation experience.",
      visibility: "public",
      join_policy: "open",
      rules: [],
      topics: [],
      require_topic: false,
    },
  });
  expect(community.ok()).toBeTruthy();
  return {
    companyName,
    company: activeCompanyId,
    post: (await post.json()).post,
    community: (await community.json()).community,
  };
}

// The startup animation leaves the rendered app inert until its reveal finishes.
// Playwright's fill can resolve against an inert input without changing its value.
export async function openReady(page: Page, url: string) {
  await page.goto(url);
  await expect(page.locator("#root")).not.toHaveAttribute("inert", "");
}
