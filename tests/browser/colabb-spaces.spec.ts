import { test, expect } from "@playwright/test";
import pg from "pg";
import { randomUUID } from "node:crypto";
// @ts-ignore Node fixture shared with the API integration suite.
import {
  spaceFixture,
  removeSpaceFixture,
  pilotIds,
} from "../spaces-fixtures.mjs";
import { openReady } from "./network-fixtures";
test.use({
  channel: process.env.SPACES_TEST_BROWSER_CHANNEL || "chrome",
  launchOptions: {
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      "--autoplay-policy=no-user-gesture-required",
    ],
  },
});
test.skip(
  !process.env.SPACES_ENABLED || !process.env.DATABASE_URL?.includes("_test"),
  "Requires the isolated Spaces test runner",
);
for (const size of [
  { width: 1366, height: 900 },
  { width: 390, height: 844 },
]) {
  test(`private audio conversation, host controls and layout at ${size.width}px`, async ({
    browser,
    baseURL,
  }) => {
    test.setTimeout(180000);
    const db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
    const people: any[] = [];
    let spaceId = "";
    const contexts = await Promise.all([
      browser.newContext({
        baseURL,
        viewport: size,
        permissions: ["microphone"],
      }),
      browser.newContext({
        baseURL,
        viewport: size,
        permissions: ["microphone"],
      }),
      browser.newContext({ baseURL, viewport: size }),
    ]);
    const [host, listener, outsider] = await Promise.all(
      contexts.map((c) => c.newPage()),
    );
    const errors: string[] = [];
    host.on("pageerror", (e) => errors.push(e.message));
    listener.on("pageerror", (e) => errors.push(e.message));
    try {
      people.push(
        await spaceFixture(db, pilotIds[0], "owner", "Alex Morgan"),
        await spaceFixture(db, pilotIds[1], "member", "Jamie Chen"),
        await spaceFixture(db, randomUUID(), "owner", "Outside member"),
      );
      for (let i = 0; i < 3; i++)
        await contexts[i].addCookies([
          {
            name: "connect_session",
            value: people[i].token,
            url: baseURL!,
            httpOnly: true,
            sameSite: "Lax",
          },
        ]);
      await openReady(outsider, "/network");
      await expect(
        outsider.getByRole("button", { name: "Spaces", exact: true }),
      ).toHaveCount(0);
      expect((await outsider.request.get("/api/spaces")).status()).toBe(404);
      await openReady(host, "/network/spaces");
      await expect(
        host.getByRole("heading", { name: "A good conversation starts here." }),
      ).toBeVisible();
      await host
        .getByRole("button", { name: "Start a Space", exact: true })
        .click();
      const title = "Commercial solar: installer office hours " + size.width;
      await host.getByLabel("What are we talking about?").fill(title);
      await host
        .getByRole("button", { name: "Start Space", exact: true })
        .click();
      await expect(host).toHaveURL(/\/network\/spaces\/[a-f0-9-]+/);
      spaceId = host.url().split("/").at(-1)!;
      await expect(
        host.getByRole("button", { name: "Turn microphone on", exact: true }),
      ).toBeVisible({ timeout: 45000 });
      await expect(
        host.getByRole("button", { name: "Turn microphone on", exact: true }),
      ).toHaveAttribute("aria-pressed", "false");
      await host
        .getByRole("button", { name: "Turn microphone on", exact: true })
        .click();
      await expect(
        host.getByRole("button", { name: "Mute microphone", exact: true }),
      ).toBeVisible();
      await openReady(listener, "/network/spaces/" + spaceId);
      await listener
        .getByRole("button", { name: "Listen in", exact: true })
        .click();
      await expect(
        listener.getByRole("button", { name: "Request mic", exact: true }),
      ).toBeVisible({ timeout: 45000 });
      await expect
        .poll(() => listener.locator(".sp-audio-elements audio").count(), {
          timeout: 20000,
        })
        .toBeGreaterThan(0);
      await expect
        .poll(
          () =>
            listener
              .locator(".sp-audio-elements audio")
              .first()
              .evaluate((el: HTMLAudioElement) => el.currentTime),
          { timeout: 20000 },
        )
        .toBeGreaterThan(0);
      await listener
        .getByRole("button", { name: "Request mic", exact: true })
        .click();
      await expect(
        host.getByRole("button", { name: /1 person wants to speak/ }),
      ).toBeVisible({ timeout: 12000 });
      await host
        .getByRole("button", { name: /1 person wants to speak/ })
        .click();
      await host.getByRole("button", { name: "Invite", exact: true }).click();
      await expect(
        listener.getByRole("button", { name: "Join stage", exact: true }),
      ).toBeVisible({ timeout: 12000 });
      await listener
        .getByRole("button", { name: "Join stage", exact: true })
        .click();
      await expect(
        listener.getByRole("button", {
          name: "Turn microphone on",
          exact: true,
        }),
      ).toBeVisible();
      await listener
        .getByRole("button", { name: "Turn microphone on", exact: true })
        .click();
      await expect
        .poll(() => host.locator(".sp-audio-elements audio").count(), {
          timeout: 20000,
        })
        .toBeGreaterThan(0);
      await listener
        .getByLabel("Ask the speakers a question")
        .fill("How do you scope battery retrofits?");
      await listener
        .getByRole("button", { name: "Send question", exact: true })
        .click();
      await host
        .getByRole("button", { name: "Questions", exact: false })
        .first()
        .click();
      await expect(
        host.getByText("How do you scope battery retrofits?", { exact: true }),
      ).toBeVisible({ timeout: 12000 });
      const overflow = await host.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1,
      );
      expect(overflow).toBe(false);
      await host.locator(".nw-main").evaluate((el) => {
        el.scrollTop = 0;
      });
      await host.screenshot({
        path: `.research/spaces-pilot/room-${size.width}.png`,
        fullPage: true,
      });
      const nav = host.getByRole("navigation", {
        name: size.width > 1000 ? "Main navigation" : "Mobile navigation",
        exact: true,
      });
      await nav.getByRole("link", { name: "Companies", exact: true }).click();
      await expect(
        host.getByRole("complementary", { name: "Live Space player" }),
      ).toBeVisible();
      await host
        .getByRole("link", { name: "Expand Space", exact: true })
        .click();
      await host.getByRole("button", { name: "Manage", exact: true }).click();
      await host.getByLabel("Manage Jamie Chen").click();
      await host
        .getByRole("button", { name: "Remove from Space", exact: true })
        .click();
      await expect(
        listener.getByRole("button", { name: "Request mic", exact: true }),
      ).toHaveCount(0, { timeout: 12000 });
      expect(
        (
          await listener.request.post("/api/spaces/" + spaceId + "/join", {
            data: {},
          })
        ).status(),
      ).toBe(403);
      await host
        .getByRole("button", { name: "End Space for everyone", exact: true })
        .click();
      await host.getByRole("button", { name: "Yes, end", exact: true }).click();
      await expect(
        host.getByText("CONVERSATION ENDED", { exact: true }),
      ).toBeVisible({ timeout: 15000 });
      expect(errors).toEqual([]);
    } finally {
      if (spaceId)
        await host.request
          .post("/api/spaces/" + spaceId + "/end", { data: {} })
          .catch(() => {});
      await Promise.all(contexts.map((c) => c.close()));
      if (spaceId) await db.query("DELETE FROM spaces WHERE id=$1", [spaceId]);
      await removeSpaceFixture(db, ...people);
      if (people[2])
        await db.query("DELETE FROM companies WHERE id=$1", [
          people[2].company,
        ]);
      await db.end();
    }
  });
}
