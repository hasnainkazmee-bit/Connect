import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";
import { mp4OfSize } from "../fixtures/video.mjs";
import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test";

async function fixture(request: APIRequestContext, baseURL: string) {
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
async function openReady(page: Page, url: string) {
  await page.goto(url);
  await expect(page.locator("#root")).not.toHaveAttribute("inert", "");
}

test("Network keeps sidebars anchored, hides scrollbar chrome and fits phone navigation", async ({
  page,
  request,
  baseURL,
}) => {
  const f = await fixture(request, baseURL!);
  await page.context().addCookies((await request.storageState()).cookies);
  // The refill assertion needs at least four other companies, even on a fresh DB.
  const suggestionsDb = new pg.Pool({
    connectionString: process.env.DATABASE_URL,
  });
  try {
    await suggestionsDb.query(`WITH seed AS MATERIALIZED (
      SELECT gen_random_uuid() AS user_id,gen_random_uuid() AS company_id,gen_random_uuid()::text AS suffix FROM generate_series(1,4)
    ), people AS (
      INSERT INTO users(id,email,name,password_hash,email_verified_at,onboarding_completed_at)
      SELECT user_id,suffix||'@example.test','Suggested owner','test',now(),now() FROM seed RETURNING id
    ), companies AS (
      INSERT INTO companies(id,slug,username,name,description,website,logo_url,location,listing_status)
      SELECT company_id,'suggested-'||left(suffix,16),'suggested-'||left(suffix,16),'Suggested solar '||left(suffix,8),
        'A solar company sharing installation knowledge, project experience and useful industry updates.',
        'https://example.test','/assets/solar.jpg','Cleveland, OH','managed' FROM seed RETURNING id
    ) INSERT INTO memberships(user_id,company_id,role) SELECT s.user_id,s.company_id,'owner' FROM seed s JOIN people u ON u.id=s.user_id JOIN companies c ON c.id=s.company_id`);
  } finally {
    await suggestionsDb.end();
  }
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await openReady(page, "/");
  await expect(page).toHaveURL(/\/network$/);
  await expect(
    page.getByRole("main", { name: "Network content", exact: true }),
  ).toBeVisible();
  for (const width of [1882, 1366]) {
    await page.setViewportSize({ width, height: 900 });
    let anchors: { x: number; y: number; width: number }[] | undefined;
    for (const path of [
      "/network",
      "/network/saved",
      "/network/communities",
      `/network/communities/${f.community.id}`,
      `/network/companies/${f.company}`,
    ]) {
      await openReady(page, path);
      await expect(page.locator(".nw-workspace")).toBeVisible();
      expect(
        await page
          .locator(".nw-sidebar > nav > button")
          .evaluateAll((nodes) =>
            nodes.slice(0, 2).map((node) => node.textContent?.trim()),
          ),
      ).toEqual(["Feed", "RFPs"]);
      await expect(page.locator(".nw-content [role=alert]")).toHaveCount(0);
      const current = await page
        .locator(".nw-sidebar, .nw-context")
        .evaluateAll((elements) =>
          elements.map((e) => {
            const r = e.getBoundingClientRect();
            return { x: r.x, y: r.y, width: r.width };
          }),
        );
      if (anchors) expect(current).toEqual(anchors);
      else anchors = current;
      expect(
        await page
          .locator(".nw-content")
          .evaluate((e) => getComputedStyle(e).scrollbarWidth),
      ).toBe("none");
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBeTruthy();
    }
  }
  await page.setViewportSize({ width: 1882, height: 900 });
  await openReady(page, "/network");
  const suggestions = page.locator(".nw-context .nw-suggestion");
  await expect(suggestions).toHaveCount(3);
  const names = await suggestions.locator("strong").allTextContents();
  await suggestions
    .first()
    .getByRole("button", { name: /Follow/ })
    .click();
  await expect(suggestions).toHaveCount(3);
  await expect(suggestions.first().locator("strong")).toHaveText(names[1]);
  await expect(suggestions.nth(1).locator("strong")).toHaveText(names[2]);
  await expect(
    suggestions.locator("strong").filter({ hasText: names[0] }),
  ).toHaveCount(0);
  await page.reload();
  await expect(suggestions).toHaveCount(3);
  await expect(
    suggestions.locator("strong").filter({ hasText: names[0] }),
  ).toHaveCount(0);
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await openReady(page, "/network");
    const header = page.locator(".jobs-site-header");
    await expect(
      header.getByRole("link", { name: "Colabb beta, home", exact: true }),
    ).toBeVisible();
    await expect(
      header.getByRole("link", { name: "Post a job", exact: true }),
    ).toBeVisible();
    const controls = await header
      .locator(
        ".social-brand, .social-header-actions > a, .social-header-actions > details > summary",
      )
      .evaluateAll((elements) =>
        elements
          .map((element) => {
            const rect = element.getBoundingClientRect();
            return {
              left: rect.left,
              right: rect.right,
              width: rect.width,
              height: rect.height,
            };
          })
          .filter((rect) => rect.width > 0 && rect.height > 0),
      );
    // The global notification bell remains reachable beside the logo, post
    // action and company menu, including on small phones.
    // Check their actual boundaries, not only the document's scroll width.
    expect(controls).toHaveLength(4);
    for (const [index, control] of controls.entries()) {
      expect(control.left).toBeGreaterThanOrEqual(0);
      expect(control.right).toBeLessThanOrEqual(width);
      expect(control.width).toBeGreaterThan(0);
      expect(control.height).toBeGreaterThan(0);
      if (index)
        expect(controls[index - 1].right).toBeLessThanOrEqual(
          control.left + 0.5,
        );
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await openReady(page, "/network");
  await expect(page.locator(".nw-workspace")).toBeVisible();
  await expect(
    page.getByRole("navigation", { name: "Network sections", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".nw-mobile-tabs button")).toHaveText([
    "Feed",
    "RFPs",
    "Communities",
    "Saved posts",
    "Drafts",
    "Notifications",
  ]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
  await page
    .getByRole("navigation", { name: "Network sections", exact: true })
    .getByRole("button", { name: "Communities", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Find your conversations." }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test("Saved posts and focused comments persist through reload", async ({
  page,
  request,
  baseURL,
}) => {
  const f = await fixture(request, baseURL!);
  await page.context().addCookies((await request.storageState()).cookies);
  await openReady(page, `/network/posts/${f.post.id}`);
  await expect(
    page.getByLabel("Write a comment", { exact: true }),
  ).toBeVisible();
  const caption = await page.locator(".nw-post-body").boundingBox();
  const photo = await page.locator(".nw-post img").last().boundingBox();
  expect(caption).not.toBeNull();
  expect(photo).not.toBeNull();
  expect(caption!.y + caption!.height).toBeLessThanOrEqual(photo!.y);
  const author = await page
    .locator(".nw-post-author > div:nth-child(2)")
    .boundingBox();
  expect(caption!.y - author!.y - author!.height).toBeLessThan(20);
  expect(
    await page
      .locator(".nw-post-body")
      .evaluate((element) => parseFloat(getComputedStyle(element).fontSize)),
  ).toBeGreaterThanOrEqual(15);
  // An empty thread should be one compact input, not an empty-state panel.
  await expect(
    page.getByRole("status", { name: "Loading comments", exact: true }),
  ).toHaveCount(0);
  expect(
    (await page.locator(".nw-comments").boundingBox())!.height,
  ).toBeLessThan(100);
  await page.getByRole("button", { name: "Save post", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Unsave post", exact: true }),
  ).toBeVisible();
  await page
    .getByLabel("Write a comment", { exact: true })
    .fill("The site plans are ready to review.");
  await page.getByRole("button", { name: "Post comment", exact: true }).click();
  await expect(
    page
      .locator(".nw-comment")
      .getByText("The site plans are ready to review.", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Read 1 comment", exact: true }),
  ).toHaveText("1");
  await page.reload();
  await expect(
    page
      .locator(".nw-comment")
      .getByText("The site plans are ready to review.", { exact: true }),
  ).toBeVisible();
  await openReady(page, "/network/saved");
  await expect(
    page.getByText(
      "A rooftop installation, from planning to the final checks.",
      { exact: true },
    ),
  ).toBeVisible();
  await page
    .getByRole("button", {
      name: "View post and comments, image 1 of 1",
      exact: true,
    })
    .click();
  await expect(page).toHaveURL(new RegExp(`/network/posts/${f.post.id}$`));
  await expect(page.locator(".nw-file-viewer")).toHaveCount(0);
  await expect(page.locator(".nw-post-detail > .nw-comments")).toBeVisible();
  await page
    .getByRole("button", { name: "Read 1 comment", exact: true })
    .click();
  await expect(page.locator("#network-comment")).toBeFocused();
  // Focusing a comment must scroll only its pane, never tuck the fixed shell
  // underneath the navigation as the browser's scrollIntoView previously did.
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  const shellTop = await page
    .locator(".nw-sidebar")
    .evaluate((e) => e.getBoundingClientRect().top);
  const headerBottom = await page
    .locator(".jobs-site-header")
    .evaluate((e) => e.getBoundingClientRect().bottom);
  expect(shellTop).toBeGreaterThanOrEqual(headerBottom);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const comment = page
    .locator(".nw-comment")
    .filter({ hasText: "The site plans are ready to review." });
  await comment.getByRole("button", { name: "Reply", exact: true }).click();
  await page
    .getByLabel("Write a reply", { exact: true })
    .fill("The electrical drawings are attached to the job.");
  await page.getByRole("button", { name: "Post reply", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Read 2 comments", exact: true }),
  ).toHaveText("2");
  const replyText = page.getByText(
    "The electrical drawings are attached to the job.",
    { exact: true },
  );
  await expect(replyText).toBeVisible();
  await page.getByRole("button", { name: "Hide reply", exact: true }).click();
  await expect(replyText).not.toBeVisible();
  await page.getByRole("button", { name: "View 1 reply", exact: true }).click();
  await expect(replyText).toBeVisible();
  await comment.getByRole("button", { name: "Delete", exact: true }).click();
  await comment
    .getByRole("button", { name: "Delete comment", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Read 1 comment", exact: true }),
  ).toHaveText("1");
  await expect(
    page.getByText("The electrical drawings are attached to the job.", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Comments 1", exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Read 1 comment", exact: true }),
  ).toHaveText("1");
  await expect(replyText).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Hide reply", exact: true }),
  ).toBeVisible();
});

test("Feed comments open in place, keep drafts and support replies on desktop and phone", async ({
  page,
  request,
  baseURL,
}) => {
  const f = await fixture(request, baseURL!);
  for (let i = 1; i <= 4; i++) {
    const response = await request.post(
      `/api/network-v2/posts/${f.post.id}/comments`,
      { data: { client_id: randomUUID(), body: `Site detail ${i}` } },
    );
    expect(response.ok()).toBeTruthy();
  }
  const second = await request.post("/api/network-v2/posts", {
    data: {
      client_id: randomUUID(),
      kind: "post",
      body: "A separate conversation about batteries.",
      comments_open: true,
    },
  });
  expect(second.ok()).toBeTruthy();
  await page.context().addCookies((await request.storageState()).cookies);
  let commentReads = 0;
  page.on("request", (r) => {
    if (
      r.method() === "GET" &&
      new URL(r.url()).pathname ===
        `/api/network-v2/posts/${f.post.id}/comments`
    )
      commentReads++;
  });
  await openReady(page, "/network");
  const card = page.locator(".nw-post").filter({ hasText: f.post.body });
  const other = page
    .locator(".nw-post")
    .filter({ hasText: "A separate conversation about batteries." });
  await expect(card).toBeVisible();
  expect(commentReads).toBe(0);
  const url = page.url();
  await card
    .getByRole("button", { name: "Read 4 comments", exact: true })
    .click();
  const input = card.getByLabel("Write a comment", { exact: true });
  await expect(input).toBeFocused();
  await expect(card.locator(".nw-comment-thread")).toHaveCount(3);
  await expect(page).toHaveURL(url);
  expect(commentReads).toBe(1);
  await card
    .getByRole("button", { name: "View more comments", exact: true })
    .click();
  await expect(card.getByText("Site detail 4", { exact: true })).toBeVisible();
  await input.fill("Keep this draft while I read the feed.");
  await card
    .getByRole("button", { name: "Close comments", exact: true })
    .click();
  await expect(input).toHaveCount(0);
  await expect(
    card.getByRole("button", { name: "Read 4 comments", exact: true }),
  ).toBeFocused();
  await card
    .getByRole("button", { name: "View all 4 comments", exact: true })
    .click();
  await expect(input).toHaveValue("Keep this draft while I read the feed.");
  await expect(
    card.getByRole("status", { name: "Loading comments", exact: true }),
  ).toHaveCount(0);
  await input.press("Enter");
  await expect(
    card.getByRole("button", { name: "Read 5 comments", exact: true }),
  ).toBeVisible();
  const comment = card
    .locator(".nw-comment")
    .filter({ hasText: "Keep this draft while I read the feed." });
  await comment.getByRole("button", { name: "Reply", exact: true }).click();
  await card
    .getByLabel("Write a reply", { exact: true })
    .fill("The installation is ready.");
  await card.getByLabel("Write a reply", { exact: true }).press("Enter");
  await expect(
    card.getByRole("button", { name: "Read 6 comments", exact: true }),
  ).toBeVisible();
  await other
    .getByRole("button", { name: "Read comments", exact: true })
    .click();
  await expect(
    other.getByLabel("Write a comment", { exact: true }),
  ).toBeFocused();
  await expect(input).not.toBeFocused();
  for (const width of [1366, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await card
      .getByRole("button", { name: "Read 6 comments", exact: true })
      .click();
    await expect(input).toBeFocused();
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBeTruthy();
    await expect(page).toHaveURL(url);
    await page.screenshot({
      path: test.info().outputPath(`inline-comments-${width}.png`),
    });
  }
  await page.reload();
  await card
    .getByRole("button", { name: "Read 6 comments", exact: true })
    .click();
  await card
    .getByRole("button", { name: "View more comments", exact: true })
    .click();
  await expect(
    card.getByText("The installation is ready.", { exact: true }),
  ).toBeVisible();
});

test("Compact comments support mentions, multiline text and phone editing", async ({
  page,
  request,
  baseURL,
}) => {
  const f = await fixture(request, baseURL!);
  await page.context().addCookies((await request.storageState()).cookies);
  let releaseComments!: () => void;
  const commentsGate = new Promise<void>((resolve) => {
    releaseComments = resolve;
  });
  let initialCommentsFetched = false;
  await page.route(
    `**/api/network-v2/posts/${f.post.id}/comments?*`,
    async (route) => {
      const response = await route.fetch();
      initialCommentsFetched = true;
      await commentsGate;
      await route.fulfill({ response });
    },
  );
  const commentsResponse = page.waitForResponse(
    (r) =>
      r.request().method() === "GET" &&
      new URL(r.url()).pathname ===
        `/api/network-v2/posts/${f.post.id}/comments`,
  );
  await openReady(page, `/network/posts/${f.post.id}`);
  const input = page.getByLabel("Write a comment", { exact: true });
  const send = page.getByRole("button", { name: "Post comment", exact: true });
  await expect(send).toBeDisabled();
  const comment = page.locator(".nw-comment-thread");
  try {
    await expect.poll(() => initialCommentsFetched).toBe(true);
    await input.fill(`@${f.companyName.slice(0, 30)}`);
    await expect(
      page.getByRole("option").filter({ hasText: f.companyName }),
    ).toBeVisible();
    await input.press("Enter");
    await expect(input).toHaveValue(`@${f.companyName} `);
    // Selecting a mention must not submit the comment.
    await expect(page.locator(".nw-comment-thread")).toHaveCount(0);
    await input.press("Shift+Enter");
    await input.pressSequentially("Can you share the plans?");
    await expect(input).toHaveValue(
      `@${f.companyName} \nCan you share the plans?`,
    );
    await input.press("Enter");
    await expect(comment).toBeVisible();
  } finally {
    releaseComments();
  }
  await commentsResponse;
  // The older empty response must not erase the newly submitted comment.
  await expect(comment).toHaveCount(1);
  await expect(comment).toContainText("Can you share the plans?");
  await expect(
    comment.getByRole("link", { name: `@${f.companyName}`, exact: true }),
  ).toBeVisible();
  await expect(input).toHaveValue("");
  await expect(send).toBeDisabled();
  for (const width of [1366, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await page
      .getByRole("button", { name: "Read 1 comment", exact: true })
      .click();
    await expect(input).toBeFocused();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBeTruthy();
    const entry = await page.locator(".nw-comment-entry").boundingBox();
    expect(entry!.height).toBeLessThan(52);
    await expect(input).toHaveCSS("border-top-width", "0px");
    await expect(input).toHaveCSS("box-shadow", "none");
    const button = await send.boundingBox();
    expect(button!.y).toBeGreaterThanOrEqual(entry!.y);
    expect(button!.y + button!.height).toBeLessThanOrEqual(
      entry!.y + entry!.height,
    );
    await page.screenshot({
      path: test.info().outputPath(`compact-comments-${width}.png`),
    });
  }
  await comment.getByRole("button", { name: "Edit", exact: true }).click();
  await comment
    .getByLabel("Edit comment", { exact: true })
    .fill("The updated plans are ready.");
  await comment
    .getByRole("button", { name: "Save changes", exact: true })
    .click();
  await expect(comment.getByLabel("Edit comment", { exact: true })).toHaveCount(
    0,
  );
  await expect(
    page.getByText("The updated plans are ready.", { exact: true }),
  ).toBeVisible();
});

test("Community visibility choices fit their labels on desktop and phone", async ({
  page,
  request,
  baseURL,
}) => {
  await fixture(request, baseURL!);
  await page.context().addCookies((await request.storageState()).cookies);
  await openReady(page, "/network/communities/new");
  for (const width of [1580, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const choices = page.locator(".nc-options label");
    await expect(choices).toHaveCount(2);
    const boxes = await choices.evaluateAll((labels) =>
      labels.map((label) => {
        const radio = label.querySelector("input")!.getBoundingClientRect();
        const text = label.querySelector("span")!.getBoundingClientRect();
        const box = label.getBoundingClientRect();
        return {
          width: radio.width,
          height: radio.height,
          contains:
            text.left >= box.left &&
            text.right <= box.right &&
            text.bottom <= box.bottom,
          separated: text.left >= radio.right,
        };
      }),
    );
    for (const box of boxes) {
      expect(box.width).toBeLessThanOrEqual(24);
      expect(box.height).toBeLessThanOrEqual(24);
      expect(box.contains).toBeTruthy();
      expect(box.separated).toBeTruthy();
    }
    await expect(page.locator("#colabb-startup")).toHaveCount(0);
    await page.locator(".nc-options").scrollIntoViewIfNeeded();
    await page.screenshot({
      path: test.info().outputPath(`community-choices-${width}.png`),
    });
    await page.getByRole("radio", { name: /Private/ }).check();
    await expect(page.getByRole("radio", { name: /Private/ })).toBeChecked();
    await expect(page.getByLabel("How people join")).toHaveValue("approval");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBeTruthy();
  }
});

test("Hosts configure the only post types shown to members, and published labels survive later edits", async ({
  page,
  request,
  baseURL,
}) => {
  const f = await fixture(request, baseURL!);
  await page.context().addCookies((await request.storageState()).cookies);
  await openReady(page, `/network/communities/${f.community.id}`);
  await page
    .getByRole("button", { name: "New post", exact: true })
    .first()
    .click();
  await expect(
    page.getByRole("combobox", { name: "Post type (optional)", exact: true }),
  ).toHaveCount(0);
  await openReady(page, `/network/communities/${f.community.id}`);
  await page
    .getByRole("link", { name: "Community settings", exact: true })
    .first()
    .click();
  await expect(page).toHaveURL(
    new RegExp(`/communities/${f.community.id}/manage/settings$`),
  );
  await page
    .getByRole("navigation", { name: "Community settings" })
    .getByRole("button", { name: "Post types", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Add your first post type", exact: true })
    .click();
  await page
    .getByLabel("Type name", { exact: true })
    .fill("Need surplus modules");
  await page
    .getByLabel("How this type works", { exact: true })
    .selectOption("sourcing");
  await page
    .getByRole("button", { name: "Save post types", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Save post types", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByText("All changes saved", { exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: test.info().outputPath("community-post-types.png"),
  });
  await page
    .getByRole("button", { name: "View community", exact: true })
    .click();
  await page
    .getByRole("button", { name: "New post", exact: true })
    .first()
    .click();
  const type = page.getByRole("combobox", {
    name: "Post type (optional)",
    exact: true,
  });
  await expect(type.locator("option")).toHaveText([
    "No post type",
    "Need surplus modules",
  ]);
  await type.selectOption({ label: "Need surplus modules" });
  await page
    .getByLabel("Give your discussion a title", { exact: true })
    .fill("Two pallets needed in Ohio");
  await page
    .getByLabel("Details", { exact: true })
    .fill(
      "We need two pallets of solar modules for the upcoming installation.",
    );
  await page.getByRole("button", { name: "Publish post", exact: true }).click();
  await expect(page).toHaveURL(/\/network\/posts\//);
  const postUrl = page.url();
  await expect(page.locator(".nw-post-copy .nw-badge")).toHaveText(
    "Need surplus modules",
  );
  await page
    .getByLabel("Write a comment", { exact: true })
    .fill("What wattage is needed?");
  await page.getByRole("button", { name: "Post comment", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Read 1 comment", exact: true }),
  ).toContainText("1");
  for (const [width, height] of [
    [1440, 1000],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    await expect(page.locator("#network-comment")).toBeVisible();
    await page.screenshot({
      path: test.info().outputPath(`community-discussion-${width}.png`),
    });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await openReady(
    page,
    `/network/communities/${f.community.id}/manage/post-types`,
  );
  await page.getByLabel("Type name", { exact: true }).fill("Module requests");
  await page
    .getByRole("button", { name: "Save post types", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Save post types", exact: true }),
  ).toBeDisabled();
  await openReady(page, postUrl);
  await expect(page.locator(".nw-post-copy .nw-badge")).toHaveText(
    "Need surplus modules",
  );
  await expect(
    page.getByRole("button", { name: "Read 1 comment", exact: true }),
  ).toContainText("1");
  await openReady(page, `/network/communities/${f.community.id}`);
  const communityUrl = page.url();
  const row = page
    .locator(".nc-discussion")
    .filter({ hasText: "Two pallets needed in Ohio" });
  await row
    .getByRole("button", { name: "Read 1 comment", exact: true })
    .click();
  await expect(page).toHaveURL(communityUrl);
  await expect(
    row.getByLabel("Write a comment", { exact: true }),
  ).toBeFocused();
  await row
    .getByLabel("Write a comment", { exact: true })
    .fill("Any brand preference?");
  await row.getByLabel("Write a comment", { exact: true }).press("Enter");
  await expect(
    row.getByRole("button", { name: "Read 2 comments", exact: true }),
  ).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await row
    .getByRole("button", { name: "Read 2 comments", exact: true })
    .click();
  await expect(
    row.getByLabel("Write a comment", { exact: true }),
  ).toBeFocused();
  expect(
    (await row.getByLabel("Write a comment", { exact: true }).boundingBox())!
      .width,
  ).toBeGreaterThan(180);
  await page.screenshot({
    path: test.info().outputPath("community-inline-comments-390.png"),
  });
});

test("Composer attachment controls never publish and edited posts warn before leaving", async ({
  page,
  request,
  baseURL,
}) => {
  const f = await fixture(request, baseURL!);
  await page.context().addCookies((await request.storageState()).cookies);
  await openReady(page, "/network");
  await page
    .getByRole("button", {
      name: "Share an update, ask a question…",
      exact: true,
    })
    .click();
  await page
    .getByLabel("Caption", { exact: true })
    .fill("A draft that must stay private while previewing its photos.");
  const photo = await readFile("apps/colabb/public/assets/solar.jpg");
  await page.locator('input[type="file"]').setInputFiles([
    { name: "roof-one.jpg", mimeType: "image/jpeg", buffer: photo },
    { name: "roof-two.jpg", mimeType: "image/jpeg", buffer: photo },
  ]);
  await expect(page.locator(".nw-compose-card .nw-gallery-slide")).toHaveCount(
    2,
  );
  await expect(page.getByText("Draft saved", { exact: true })).toBeVisible();
  const draftURL = page.url(),
    publishes: string[] = [];
  page.on("request", (r) => {
    if (
      r.method() === "POST" &&
      new URL(r.url()).pathname === "/api/network-v2/posts"
    )
      publishes.push(r.url());
  });
  // Parallel uploads can leave the scroll-snap gallery on either photo. Start
  // from a known image before checking navigation; neither control may publish.
  await page
    .locator(".nw-compose-card")
    .getByRole("button", { name: "Show image 1", exact: true })
    .click();
  await expect(page.locator(".nw-compose-card .nw-gallery-count")).toHaveText(
    "1 / 2",
  );
  await page
    .locator(".nw-compose-card")
    .getByRole("button", { name: "Next image", exact: true })
    .click();
  await expect(page.locator(".nw-compose-card .nw-gallery-count")).toHaveText(
    "2 / 2",
  );
  await page
    .locator(".nw-compose-card")
    .getByRole("button", { name: "Show image 1", exact: true })
    .click();
  await expect(page.locator(".nw-compose-card .nw-gallery-count")).toHaveText(
    "1 / 2",
  );
  await page.locator(".nw-compose-card .nw-gallery-slide").first().click();
  await expect(
    page.getByRole("heading", { name: "Adjust photo", exact: true }),
  ).toBeVisible();
  expect(publishes).toEqual([]);
  await page.getByRole("button", { name: "Back to post", exact: true }).click();
  await expect(page).toHaveURL(draftURL);
  await expect(page.getByLabel("Caption", { exact: true })).toHaveValue(
    "A draft that must stay private while previewing its photos.",
  );
  await openReady(page, `/network/posts/${f.post.id}/edit`);
  await page
    .getByLabel("Caption", { exact: true })
    .fill("An unsaved edit that must not disappear silently.");
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(
    page.getByRole("button", { name: /Keep editing|Stay/ }),
  ).toBeVisible();
  expect(publishes).toEqual([]);
});

test("MP4 upload resumes failed parts, publishes and plays", async ({
  page,
  request,
  baseURL,
}) => {
  await fixture(request, baseURL!);
  await page.context().addCookies((await request.storageState()).cookies);
  await openReady(page, `/network/compose/${randomUUID()}`);
  await page
    .getByLabel("Caption", { exact: true })
    .fill("A site video, ready to share.");
  let interruption = false,
    throttled = false;
  await page.route("**/api/network-v2/files/chunks?*", async (route) => {
    const request = route.request(),
      q = new URL(request.url()).searchParams;
    if (request.method() === "POST" && q.get("part") === "1" && !interruption) {
      interruption = true;
      return route.abort("connectionreset");
    }
    if (request.method() === "POST" && q.get("part") === "2" && !throttled) {
      throttled = true;
      return route.fulfill({
        status: 429,
        contentType: "application/json",
        headers: { "retry-after": "1" },
        body: JSON.stringify({ error: "Wait for the upload window." }),
      });
    }
    await route.continue();
  });
  await page.locator('input[type="file"]').setInputFiles({
    name: "Sunhub — RE+ 2026.mp4",
    mimeType: "video/mp4",
    buffer: await mp4OfSize(Math.floor(6.5 * 1024 * 1024)),
  });
  const preview = page.locator(".nw-compose-card video");
  await expect(preview).toBeVisible({ timeout: 90000 });
  expect(interruption).toBe(true);
  expect(throttled).toBe(true);
  await expect(page.getByText("File not found.", { exact: true })).toHaveCount(
    0,
  );
  await expect
    .poll(() => preview.evaluate((v: HTMLVideoElement) => v.videoWidth))
    .toBe(320);
  await page.getByRole("button", { name: "Post", exact: true }).click();
  await expect(page).toHaveURL(/\/network\/posts\//);
  const video = page.locator(".nw-post-detail video");
  await expect(video).toBeVisible();
  await expect(video).not.toHaveAttribute("controls");
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => !v.paused))
    .toBe(true);
  if (
    await page
      .getByRole("button", { name: "Unmute video", exact: true })
      .isVisible()
  )
    await page
      .getByRole("button", { name: "Unmute video", exact: true })
      .click();
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.muted))
    .toBe(false);
  await page.getByRole("button", { name: "Pause video", exact: true }).click();
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.paused))
    .toBe(true);
  await page
    .getByRole("slider", { name: "Video progress", exact: true })
    .fill("0.5");
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeCloseTo(0.5, 1);
  await page.getByRole("button", { name: "Play video", exact: true }).click();
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0);
  await page.reload();
  await expect(video).toBeVisible();
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.videoWidth))
    .toBe(320);
});

test("Photo selection order survives parallel uploads and photo adjustments", async ({
  page,
  request,
  baseURL,
}) => {
  await fixture(request, baseURL!);
  await page.context().addCookies((await request.storageState()).cookies);
  const photo = await readFile("apps/colabb/public/assets/solar.jpg");
  // The first selected photo deliberately finishes last.
  await page.route("**/api/network-v2/files?*", async (route) => {
    if (new URL(route.request().url()).searchParams.get("name") === "first.jpg")
      await new Promise((resolve) => setTimeout(resolve, 800));
    await route.continue();
  });
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await openReady(page, `/network/compose/${randomUUID()}`);
    await page
      .getByLabel("Caption", { exact: true })
      .fill("Local photo-order check.");
    const pickerPromise = page.waitForEvent("filechooser");
    await page.locator(".nw-media-dropzone").click();
    await (
      await pickerPromise
    ).setFiles([
      { name: "first.jpg", mimeType: "image/jpeg", buffer: photo },
      { name: "second.jpg", mimeType: "image/jpeg", buffer: photo },
    ]);
    const attachments = page.locator(".nw-compose-card .nw-gallery-slide");
    await expect(attachments).toHaveCount(2);
    await expect(attachments.nth(0).locator("img")).toHaveAttribute(
      "alt",
      "first.jpg",
    );
    await expect(attachments.nth(1).locator("img")).toHaveAttribute(
      "alt",
      "second.jpg",
    );
    await attachments.nth(0).click();
    await page
      .getByRole("radio", { name: "Fit whole photo", exact: true })
      .check();
    await expect(
      page.getByRole("slider", { name: "Zoom", exact: true }),
    ).toHaveCount(0);
    const frame = await page.locator(".nw-fit-frame").boundingBox();
    expect(frame).not.toBeNull();
    expect(frame!.width / frame!.height).toBeCloseTo(4 / 5, 2);
    expect(frame!.height).toBeLessThanOrEqual(550);
    await page
      .getByRole("button", { name: "Use this photo", exact: true })
      .click();
    await expect(page.getByLabel("Caption", { exact: true })).toBeVisible();
    await expect(attachments).toHaveCount(2);
    await expect(attachments.nth(0).locator("img")).toHaveAttribute(
      "alt",
      "first.jpg",
    );
    await expect(attachments.nth(1).locator("img")).toHaveAttribute(
      "alt",
      "second.jpg",
    );
    await page.getByRole("button", { name: "Post", exact: true }).click();
    await expect(page).toHaveURL(/\/network\/posts\//);
    const postId = new URL(page.url()).pathname.split("/").at(-1);
    const result = await request.get(`/api/network-v2/posts/${postId}`);
    expect(result.ok()).toBeTruthy();
    expect(
      (await result.json()).post.files.map(
        (file: { name: string }) => file.name,
      ),
    ).toEqual(["first.jpg", "second.jpg"]);
  }
});

test("Video autoplay follows visibility and respects manual pause and reduced motion", async ({
  page,
  request,
  baseURL,
}) => {
  await fixture(request, baseURL!);
  const ids: string[] = [];
  const clip = await readFile("tests/fixtures/clip.mp4");
  for (let i = 0; i < 4; i++) {
    const upload = await request.post(
      "/api/network-v2/files?name=visibility.mp4",
      {
        headers: { "content-type": "video/mp4" },
        data: clip,
      },
    );
    expect(upload.ok()).toBeTruthy();
    const { file } = await upload.json();
    const response = await request.post("/api/network-v2/posts", {
      data: {
        client_id: randomUUID(),
        kind: "post",
        body: `Video visibility check ${i}`,
        file_ids: [file.id],
        comments_open: true,
      },
    });
    expect(response.ok()).toBeTruthy();
    ids.push((await response.json()).post.id);
  }
  await page.context().addCookies((await request.storageState()).cookies);
  await page.setViewportSize({ width: 1366, height: 844 });
  await openReady(page, "/network");
  const first = page
    .locator(".nw-post")
    .filter({ hasText: "Video visibility check 3" });
  const last = page
    .locator(".nw-post")
    .filter({ hasText: "Video visibility check 0" });
  const video = first.locator("video"),
    lastVideo = last.locator("video");
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => !v.paused))
    .toBe(true);
  await lastVideo.scrollIntoViewIfNeeded();
  await expect
    .poll(() => lastVideo.evaluate((v: HTMLVideoElement) => !v.paused))
    .toBe(true);
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.paused && v.muted))
    .toBe(true);
  expect(
    await page
      .locator(".nw-post video")
      .evaluateAll(
        (videos: HTMLVideoElement[]) => videos.filter((v) => !v.paused).length,
      ),
  ).toBe(1);
  await last.getByRole("button", { name: "Pause video", exact: true }).click();
  await video.scrollIntoViewIfNeeded();
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => !v.paused))
    .toBe(true);
  await lastVideo.scrollIntoViewIfNeeded();
  await expect(
    last.getByRole("button", { name: "Play video", exact: true }),
  ).toBeVisible();
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.paused && v.muted))
    .toBe(true);
  await last
    .getByRole("button", {
      name: "Open visibility.mp4 full screen",
      exact: true,
    })
    .click();
  await expect
    .poll(() => page.evaluate(() => !!document.fullscreenElement))
    .toBe(true);
  await last
    .getByRole("button", { name: "Exit video full screen", exact: true })
    .click();
  await expect
    .poll(() => page.evaluate(() => !!document.fullscreenElement))
    .toBe(false);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 844 });
  await openReady(page, `/network/posts/${ids[0]}`);
  const phoneVideo = page.locator(".nw-post video");
  await expect
    .poll(() => phoneVideo.evaluate((v: HTMLVideoElement) => v.readyState >= 1))
    .toBe(true);
  expect(await phoneVideo.evaluate((v: HTMLVideoElement) => v.paused)).toBe(
    true,
  );
  await page.getByRole("button", { name: "Play video", exact: true }).click();
  await expect
    .poll(() => phoneVideo.evaluate((v: HTMLVideoElement) => !v.paused))
    .toBe(true);
  await page.screenshot({
    path: test.info().outputPath("video-controls-390.png"),
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
});

test("Portrait video fills the card, overlays actions and restores sound only in view", async ({
  request,
  baseURL,
  playwright,
}) => {
  await fixture(request, baseURL!);
  const upload = await request.post(
    "/api/network-v2/files?name=portrait-audio.mp4",
    {
      headers: { "content-type": "video/mp4" },
      data: await readFile("tests/fixtures/portrait-audio.mp4"),
    },
  );
  expect(upload.ok()).toBeTruthy();
  const { file } = await upload.json();
  const published = await request.post("/api/network-v2/posts", {
    data: {
      client_id: randomUUID(),
      kind: "post",
      body: "Portrait video with sound",
      file_ids: [file.id],
      comments_open: true,
    },
  });
  expect(published.ok()).toBeTruthy();
  const { post } = await published.json();
  const browser = await playwright.chromium.launch({
    channel: "chrome",
    args: ["--autoplay-policy=no-user-gesture-required"],
  });
  try {
    const context = await browser.newContext({
      baseURL,
      storageState: await request.storageState(),
    });
    const page = await context.newPage();
    await page.setViewportSize({ width: 1366, height: 844 });
    await openReady(page, "/network");
    const card = page
      .locator(".nw-post")
      .filter({ hasText: "Portrait video with sound" });
    const video = card.locator("video");
    await expect
      .poll(() =>
        video.evaluate(
          (v: HTMLVideoElement) =>
            !v.paused && !v.muted && v.videoHeight > v.videoWidth,
        ),
      )
      .toBe(true);
    for (const width of [1366, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await video.scrollIntoViewIfNeeded();
      const frame = await card.locator(".nw-video-player").boundingBox();
      const media = await video.boundingBox();
      expect(Math.abs(frame!.width - media!.width)).toBeLessThan(1);
      expect(await video.evaluate((v) => getComputedStyle(v).objectFit)).toBe(
        "cover",
      );
      await expect(card.locator(".nw-post-footer")).toHaveCount(0);
      for (const name of ["Like post", "Read comments", "Save post"]) {
        const button = card.getByRole("button", { name, exact: true });
        const box = await button.boundingBox();
        expect(box!.x).toBeGreaterThanOrEqual(frame!.x);
        expect(box!.x + box!.width).toBeLessThanOrEqual(
          frame!.x + frame!.width,
        );
        expect(box!.y + box!.height).toBeLessThanOrEqual(
          frame!.y + frame!.height,
        );
      }
      if (width === 390) {
        const navigation = await page
          .getByRole("navigation", { name: "Mobile navigation" })
          .boundingBox();
        const controls = await card.locator(".nw-video-toolbar").boundingBox();
        expect(controls!.y + controls!.height).toBeLessThanOrEqual(
          navigation!.y,
        );
      }
      await page.screenshot({
        path: test.info().outputPath(`portrait-video-${width}.png`),
      });
    }
    await card.getByRole("button", { name: "Like post", exact: true }).click();
    await expect(
      card.getByRole("button", { name: "Unlike post", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await card.getByRole("button", { name: "Save post", exact: true }).click();
    await expect(
      card.getByRole("button", { name: "Unsave post", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await card
      .getByRole("button", {
        name: "Open portrait-audio.mp4 full screen",
        exact: true,
      })
      .click();
    await expect
      .poll(() => page.evaluate(() => !!document.fullscreenElement))
      .toBe(true);
    await card
      .getByRole("button", { name: "Read comments", exact: true })
      .click();
    await expect
      .poll(() => page.evaluate(() => !!document.fullscreenElement))
      .toBe(false);
    await expect(page).toHaveURL(/\/network$/);
    await expect(
      card.getByRole("textbox", { name: "Write a comment" }),
    ).toBeFocused();
    await card
      .getByRole("button", { name: "Close comments", exact: true })
      .click();
    await page
      .locator(".nw-post")
      .filter({ hasText: "A rooftop installation" })
      .scrollIntoViewIfNeeded();
    await expect
      .poll(() => video.evaluate((v: HTMLVideoElement) => v.paused && v.muted))
      .toBe(true);
    await video.scrollIntoViewIfNeeded();
    await expect
      .poll(() =>
        video.evaluate((v: HTMLVideoElement) => !v.paused && !v.muted),
      )
      .toBe(true);
    await card.getByRole("button", { name: "Mute video", exact: true }).click();
    await page
      .locator(".nw-post")
      .filter({ hasText: "A rooftop installation" })
      .scrollIntoViewIfNeeded();
    await video.scrollIntoViewIfNeeded();
    await expect
      .poll(() => video.evaluate((v: HTMLVideoElement) => !v.paused && v.muted))
      .toBe(true);
    await context.close();
  } finally {
    await browser.close();
  }
  const restricted = await playwright.chromium.launch({
    channel: "chrome",
    args: ["--autoplay-policy=document-user-activation-required"],
  });
  try {
    const context = await restricted.newContext({
      baseURL,
      storageState: await request.storageState(),
    });
    const page = await context.newPage();
    // Headless Chrome can allow audible autoplay even under its restrictive
    // flag. Exercise the exact platform rejection deterministically while
    // keeping real MP4 decoding, silent playback, and gesture recovery.
    await page.addInitScript(() => {
      const nativePlay = HTMLMediaElement.prototype.play;
      let soundAllowed = false;
      document.addEventListener(
        "pointerdown",
        () => {
          soundAllowed = true;
        },
        { once: true, capture: true },
      );
      HTMLMediaElement.prototype.play = function () {
        if (!this.muted && !soundAllowed)
          return Promise.reject(
            new DOMException("User activation required", "NotAllowedError"),
          );
        return nativePlay.call(this);
      };
    });
    await openReady(page, `/network/posts/${post.id}`);
    const video = page.locator(".nw-post video");
    await expect
      .poll(() =>
        video.evaluate((v: HTMLVideoElement) => ({
          paused: v.paused,
          muted: v.muted,
          ready: v.readyState,
          width: v.videoWidth,
          height: v.videoHeight,
          visibility: document.visibilityState,
          policy: navigator.userActivation.hasBeenActive,
        })),
      )
      .toMatchObject({ paused: false, muted: true });
    await page
      .getByRole("button", { name: "Unmute video", exact: true })
      .click();
    await expect
      .poll(() =>
        video.evaluate((v: HTMLVideoElement) => !v.paused && !v.muted),
      )
      .toBe(true);
  } finally {
    await restricted.close();
  }
});

test("Network engagement reaches the bell and sidebar live with preferences and duplicate protection", async ({
  page,
  request,
  baseURL,
  playwright,
}) => {
  const owner = await fixture(request, baseURL!);
  const actor = await playwright.request.newContext({ baseURL });
  try {
    const visitor = await fixture(actor, baseURL!);
    await page.context().addCookies((await request.storageState()).cookies);
    await page.setViewportSize({ width: 1366, height: 844 });
    await openReady(page, "/network");
    const state = (value: boolean) =>
      actor.post(`/api/network-v2/posts/${owner.post.id}/state`, {
        data: { action: "like", value },
      });
    expect((await state(true)).ok()).toBeTruthy();
    await expect(page.locator(".notifications .notification-count")).toHaveText(
      "1",
    );
    await expect(
      page
        .locator(".nw-sidebar")
        .getByRole("button", { name: "Notifications 1", exact: true }),
    ).toBeVisible();
    for (const value of [true, false, true])
      expect((await state(value)).ok()).toBeTruthy();
    const inbox = async (client = request) =>
      (await (await client.get("/api/network-v2/notifications")).json()).items;
    expect(
      (await inbox()).filter(
        (n: { type: string }) => n.type === "network_like",
      ),
    ).toHaveLength(1);
    // Self-likes never notify the author.
    await request.post(`/api/network-v2/posts/${owner.post.id}/state`, {
      data: { action: "like", value: true },
    });
    expect(
      (await inbox()).filter(
        (n: { type: string }) => n.type === "network_like",
      ),
    ).toHaveLength(1);
    const comment = await actor.post(
      `/api/network-v2/posts/${owner.post.id}/comments`,
      {
        data: {
          client_id: randomUUID(),
          body: "What a useful project update.",
        },
      },
    );
    expect(comment.ok()).toBeTruthy();
    const { comment: added } = await comment.json();
    await expect(page.locator(".notifications .notification-count")).toHaveText(
      "2",
    );
    await page
      .locator(".nw-sidebar")
      .getByRole("button", { name: "Notifications 2", exact: true })
      .click();
    await expect(
      page
        .locator(".nw-notifications")
        .getByText("Someone liked your post", { exact: true }),
    ).toBeVisible();
    await expect(
      page
        .locator(".nw-notifications")
        .getByText("New comment on your post", { exact: true }),
    ).toBeVisible();
    await request.post(`/api/network-v2/posts/${owner.post.id}/comments`, {
      data: {
        client_id: randomUUID(),
        body: "Thanks for commenting.",
        parent_id: added.id,
      },
    });
    expect(
      (await inbox(actor)).some(
        (n: { type: string }) => n.type === "network_reply",
      ),
    ).toBe(true);
    await actor.post(`/api/network-v2/posts/${visitor.post.id}/comments`, {
      data: {
        client_id: randomUUID(),
        body: "@Network Owner have a look.",
        mention_user_ids: [owner.post.author_id],
      },
    });
    await expect(
      page
        .locator(".nw-notifications")
        .getByText("You were mentioned", { exact: true }),
    ).toBeVisible();
    const preferences = (
      await (
        await request.get("/api/network-v2/notification-preferences")
      ).json()
    ).preferences;
    expect(preferences.likes).toBe(true);
    expect(
      (
        await request.put("/api/network-v2/notification-preferences", {
          data: { ...preferences, likes: false, replies: false },
        })
      ).ok(),
    ).toBeTruthy();
    // An older client must preserve the new likes preference when it omits it.
    const { likes: _likes, ...legacy } = preferences;
    await request.put("/api/network-v2/notification-preferences", {
      data: { ...legacy, replies: false },
    });
    expect(
      (
        await (
          await request.get("/api/network-v2/notification-preferences")
        ).json()
      ).preferences.likes,
    ).toBe(false);
    const next = await request.post("/api/network-v2/posts", {
      data: {
        client_id: randomUUID(),
        kind: "post",
        body: "Preference check",
        comments_open: true,
      },
    });
    const nextId = (await next.json()).post.id;
    await actor.post(`/api/network-v2/posts/${nextId}/state`, {
      data: { action: "like", value: true },
    });
    await actor.post(`/api/network-v2/posts/${nextId}/comments`, {
      data: { client_id: randomUUID(), body: "Notification preference check" },
    });
    expect(
      (await inbox()).some((n: { post_id: string }) => n.post_id === nextId),
    ).toBe(false);
  } finally {
    await actor.dispose();
  }
});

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
    const cardCount = await module.locator(".nw-recommend-card").count();
    expect(cardCount).toBeGreaterThanOrEqual(5);
    expect(cardCount).toBeLessThanOrEqual(8);
    await expect(module.getByRole("heading")).toHaveText(
      "Battery storage suppliers serving Ohio",
    );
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
    await second
      .getByRole("button", {
        name: `Not interested in ${secondName}`,
        exact: true,
      })
      .click();
    await expect(
      module.locator("strong").filter({ hasText: secondName }),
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
    await page.screenshot({
      path: ".research/stabilization-20261208/recommendations-phone.png",
    });
    await page.reload();
    await expect(page.locator(".nw-post").first()).toBeVisible();
    await expect(module).toHaveCount(0);
    const bootstrap = await (
      await request.get("/api/network-v2/bootstrap")
    ).json();
    expect(bootstrap.recommendation_policy.eligible).toBe(false);
    expect(
      bootstrap.suggested_companies.some(
        (c: { name: string }) => c.name === secondName,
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
  await expect(
    page.getByText("You’re all caught up.", { exact: true }),
  ).toBeVisible();
  expect(cursorRequests).toBe(3);
  const bodies = await page.locator(".nw-post .nw-post-body").allTextContents();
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
