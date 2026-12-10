import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fixture, openReady } from "./network-fixtures";

for (const width of [1366, 390]) {
  test(`grid viewer keeps media, comments and controls usable at ${width}px`, async ({
    page,
    browser,
    baseURL,
  }) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width, height: width > 1000 ? 768 : 844 });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const f = await fixture(page.request, baseURL!);
    const upload = async (name: string, path: string, type: string) => {
      const response = await page.request.post(
        `/api/network-v2/files?name=${name}`,
        {
          headers: { "content-type": type },
          data: await readFile(path),
        },
      );
      expect(response.ok(), await response.text()).toBeTruthy();
      return (await response.json()).file.id;
    };
    const publish = async (
      body: string,
      file_ids: string[],
      media_format = "4:5",
    ) => {
      const response = await page.request.post("/api/network-v2/posts", {
        data: {
          client_id: randomUUID(),
          kind: "post",
          body,
          file_ids,
          media_format,
        },
      });
      expect(response.ok(), await response.text()).toBeTruthy();
      return (await response.json()).post;
    };
    const movie = await publish("Commissioning day on site.", [
      await upload("progress.webm", "tests/fixtures/clip.webm", "video/webm"),
    ]);
    for (let i = 0; i < 5; i++) {
      const response = await page.request.post(
        `/api/network-v2/posts/${movie.id}/comments`,
        {
          data: {
            client_id: randomUUID(),
            body: `Site update ${i + 1}. The crew has completed the final inspection and the system is ready to commission. Thanks to everyone who helped with this project.`,
          },
        },
      );
      expect(response.ok(), await response.text()).toBeTruthy();
    }
    const photoIds = [];
    for (let i = 0; i < 2; i++)
      photoIds.push(
        await upload(
          `stage-${i}.jpg`,
          "apps/colabb/public/assets/solar.jpg",
          "image/jpeg",
        ),
      );
    await publish("From the roof to the final checks.", photoIds);
    await publish("Our next installation starts Monday.", []);
    await openReady(page, `/${f.post.company.slug}#posts`);
    const tile = page.getByRole("button", {
      name: "Open Commissioning day on site.",
      exact: true,
    });
    await tile.click();
    const dialog = page.getByRole("dialog", { name: "Company post" });
    await expect(dialog).toBeVisible();
    const rootOverflow = () =>
      page.evaluate(() => document.documentElement.style.overflow);
    expect(await rootOverflow()).toBe("hidden");
    await expect(dialog.locator(".nw-comment-thread")).toHaveCount(5);
    await expect
      .poll(() =>
        dialog
          .locator("video")
          .evaluate((v: HTMLVideoElement) => v.readyState >= 2 && !v.paused),
      )
      .toBe(true);
    const progress = dialog.getByRole("slider", { name: "Video progress" });
    const progressStyle = await progress.evaluate((el) => {
      const s = getComputedStyle(el);
      return {
        height: el.getBoundingClientRect().height,
        background: s.backgroundColor,
        borderRadius: s.borderRadius,
      };
    });
    expect(progressStyle.height).toBeLessThanOrEqual(24);
    expect(progressStyle.background).toBe("rgba(0, 0, 0, 0)");
    expect(progressStyle.borderRadius).toBe("0px");
    if (width > 1000) {
      const media = (await dialog.locator(".nw-viewer-media").boundingBox())!;
      const comments = (await dialog
        .locator(".nw-viewer-comments")
        .boundingBox())!;
      expect(media.x + media.width).toBeLessThanOrEqual(comments.x + 1);
      const bounds = (await dialog.boundingBox())!;
      expect(bounds.y).toBeGreaterThanOrEqual(20);
      expect(bounds.y + bounds.height).toBeLessThanOrEqual(748);
      expect(bounds.height).toBeLessThanOrEqual(media.height + 1);
      expect(
        await dialog
          .locator(".nw-comments-scroll")
          .evaluate((el) => el.scrollHeight > el.clientHeight),
      ).toBe(true);
    } else {
      const header = (await dialog.locator(".nw-viewer-header").boundingBox())!;
      const media = (await dialog.locator(".nw-viewer-media").boundingBox())!;
      expect(header.y + header.height).toBeLessThanOrEqual(media.y + 1);
    }
    await page.screenshot({
      path: `test-results/grid-viewer-video-${width}.png`,
    });
    await dialog
      .getByRole("button", { name: "Share post", exact: true })
      .click();
    await expect(
      dialog.getByRole("button", { name: "Link copied", exact: true }),
    ).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/${f.post.company.slug}#posts$`));
    await dialog
      .getByRole("button", { name: "Like post", exact: true })
      .click();
    await expect(
      dialog.getByRole("button", { name: "Unlike post", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await dialog
      .getByRole("button", { name: "Read 5 comments", exact: true })
      .click();
    await expect(
      dialog.getByRole("textbox", { name: "Write a comment", exact: true }),
    ).toBeFocused();
    await dialog
      .getByRole("textbox", { name: "Write a comment", exact: true })
      .fill("Looks ready for commissioning.");
    await dialog
      .getByRole("button", { name: "Post comment", exact: true })
      .click();
    await expect(dialog.locator(".nw-comment-thread")).toHaveCount(6);
    await expect(
      dialog.getByRole("button", { name: "Unlike post", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(page).toHaveURL(new RegExp(`/${f.post.company.slug}#posts$`));
    await dialog
      .getByRole("button", { name: "Close post", exact: true })
      .click();
    await expect(dialog).not.toBeVisible();
    await expect(tile).toBeFocused();
    expect(await rootOverflow()).not.toBe("hidden");
    await expect(page.locator("#posts video")).toHaveCount(0);
    await page
      .getByRole("button", {
        name: "Open From the roof to the final checks.",
        exact: true,
      })
      .click();
    await expect(dialog.locator(".nw-gallery-count")).toHaveText("1 / 2");
    await dialog
      .getByRole("button", { name: "Next image", exact: true })
      .click();
    await expect(dialog.locator(".nw-gallery-count")).toHaveText("2 / 2");
    await page.screenshot({
      path: `test-results/grid-viewer-carousel-${width}.png`,
    });
    if (width > 1000) {
      await dialog
        .getByRole("button", { name: "Previous post", exact: true })
        .click();
      await expect(dialog).toContainText(
        "Our next installation starts Monday.",
      );
      await expect(dialog.locator(".nw-viewer-media")).toHaveCount(0);
      expect((await dialog.boundingBox())!.height).toBeLessThan(450);
      await dialog
        .getByRole("button", { name: "Close post", exact: true })
        .press("ArrowRight");
      await expect(dialog).toContainText("From the roof to the final checks.");
    }
    await page.keyboard.press("Escape");
    await expect(dialog).not.toBeVisible();
    expect(await rootOverflow()).not.toBe("hidden");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    expect(errors).toEqual([]);
    const guest = await browser.newContext({
      baseURL,
      viewport: { width, height: 844 },
    });
    try {
      const visitor = await guest.newPage();
      await openReady(visitor, `/${f.post.company.slug}#posts`);
      await visitor
        .getByRole("button", {
          name: "Open Commissioning day on site.",
          exact: true,
        })
        .click();
      const guestDialog = visitor.getByRole("dialog", { name: "Company post" });
      await expect(guestDialog.locator(".nw-comment-thread")).toHaveCount(6);
      await expect(guestDialog.getByRole("textbox")).toHaveCount(0);
      await guestDialog
        .getByRole("button", { name: "Like post", exact: true })
        .click();
      await expect(visitor).toHaveURL(/\/sign(?:in|up)/);
      await expect
        .poll(() =>
          visitor.evaluate(() => document.documentElement.style.overflow),
        )
        .not.toBe("hidden");
    } finally {
      await guest.close();
    }
  });
}
