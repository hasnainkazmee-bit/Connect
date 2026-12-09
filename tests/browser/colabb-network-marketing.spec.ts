import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { expectHomeNavigation, fixture, openReady } from "./network-fixtures";

test.beforeAll(async ({ baseURL }) => {
  expect(["localhost", "127.0.0.1", "[::1]"]).toContain(
    new URL(baseURL!).hostname,
  );
});

for (const viewport of [
  { width: 1440, height: 1000 },
  { width: 390, height: 844 },
]) {
  test(`visitors read posts and comments, and sign up only to participate at ${viewport.width}px`, async ({
    page,
    request,
    baseURL,
  }) => {
    const f = await fixture(request, baseURL!);
    const comment = `Public comment ${randomUUID()}`;
    expect(
      (
        await request.post(`/api/network-v2/posts/${f.post.id}/comments`, {
          data: { client_id: randomUUID(), body: comment },
        })
      ).ok(),
    ).toBeTruthy();
    await page.setViewportSize(viewport);
    const errors: string[] = [],
      writes: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (sent) => {
      if (sent.method() !== "GET" && sent.url().includes("/api/network-v2"))
        writes.push(sent.url());
    });
    await openReady(page, "/");
    await expect(page).toHaveURL(/\/network$/);
    await expectHomeNavigation(page);
    await expect(
      page.getByRole("main", { name: "Network content", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Discover", exact: true }),
    ).toHaveAttribute("aria-current", "page");
    const card = page.getByRole("article", {
      name: `Post from ${f.companyName}`,
      exact: true,
    });
    await expect(card).toContainText(f.post.body);
    await card
      .getByRole("button", { name: "Read 1 comment", exact: true })
      .click();
    await expect(page).toHaveURL(/\/network$/);
    await expect(card.getByText(comment, { exact: true })).toBeVisible();
    await expect(card.getByRole("textbox")).toHaveCount(0);
    await expect(
      card.getByRole("button", { name: "Sign up", exact: true }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await card.getByRole("button", { name: "Like post", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Create your account.", exact: true }),
    ).toBeVisible();
    expect(writes).toEqual([]);
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await expect(page).toHaveURL(/\/network$/);
    await expect(
      card.getByRole("button", { name: "Like post", exact: true }),
    ).toHaveAttribute("aria-pressed", "false");
    // Public browsing and protected sections share the same navigation.
    // Moving between them must only change the active item, never the menu.
    for (const [label, path] of [
      ["Companies", "/providers"],
      ["Jobs", "/jobs"],
      ["My jobs", "/jobs/mine"],
      ["Inbox", "/inbox"],
    ]) {
      const navigation = await expectHomeNavigation(page);
      const anchors = await navigation
        .getByRole("link")
        .evaluateAll((links) =>
          links.map((link) => link.getBoundingClientRect().x),
        );
      await navigation.getByRole("link", { name: label, exact: true }).click();
      await expect(page).toHaveURL(new RegExp(path + "$"));
      const nextNavigation = await expectHomeNavigation(page, false);
      await expect(
        nextNavigation.getByRole("link", { name: label, exact: true }),
      ).toHaveAttribute("aria-current", "page");
      expect(
        await nextNavigation
          .getByRole("link")
          .evaluateAll((links) =>
            links.map((link) => link.getBoundingClientRect().x),
          ),
      ).toEqual(anchors);
      await nextNavigation
        .getByRole("link", { name: "Home", exact: true })
        .click();
      await expect(page).toHaveURL(/\/network$/);
    }
    await openReady(page, `/network/companies/${f.company}`);
    await expect(page.getByText(f.post.body, { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "+ Follow", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Create your account.", exact: true }),
    ).toBeVisible();
    await openReady(page, `/network/communities/${f.community.id}`);
    await expect(
      page.getByRole("heading", { name: f.community.name, exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Join community", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Create your account.", exact: true }),
    ).toBeVisible();
    expect(writes).toEqual([]);
    expect(errors).toEqual([]);
  });
}

test("public Network pages have share metadata while personal workspaces keep their sign-up gate", async ({
  page,
  request,
  baseURL,
}) => {
  const f = await fixture(request, baseURL!);
  const overview = await page.request.get("/network");
  expect(overview.ok()).toBeTruthy();
  expect(await overview.text()).toContain(
    "Company posts and communities | Colabb",
  );
  const post = await page.request.get(`/network/posts/${f.post.id}`);
  expect(await post.text()).toContain(f.companyName);
  expect(post.headers()["x-robots-tag"]).toContain("index,follow");
  expect((await page.request.get("/api/network-v2/bootstrap")).status()).toBe(
    200,
  );
  expect((await page.request.get("/api/network-v2/drafts")).status()).toBe(401);
  const communities = await page.request.get("/network/communities");
  expect(await communities.text()).toContain(f.community.name);
  expect(communities.headers()["x-robots-tag"]).toContain("index,follow");
  const robots = await (await page.request.get("/robots.txt")).text();
  expect(robots).toContain("Allow: /network/posts/");
  await openReady(page, "/network/drafts");
  await expect(
    page.getByRole("heading", { name: "Join the conversation", exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Keep browsing", exact: true }).click();
  await expect(page).toHaveURL(/\/network$/);
  await expect(
    page.getByRole("main", { name: "Network content", exact: true }),
  ).toBeVisible();
});
