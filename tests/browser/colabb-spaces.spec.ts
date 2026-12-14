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
  { width: 1366, height: 768 },
  { width: 900, height: 700 },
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
        host.getByRole("heading", { name: "Spaces", exact: true }),
      ).toBeVisible();
      // Scheduled conversations retain reminders and an obvious cancellation flow.
      const scheduled = await (
        await host.request.post("/api/spaces", {
          data: {
            title: "Battery storage planning",
            starts_at: new Date(Date.now() + 86400000).toISOString(),
          },
        })
      ).json();
      await openReady(listener, "/network/spaces");
      await listener
        .getByRole("button", {
          name: "Remind me about Battery storage planning",
          exact: true,
        })
        .click();
      await expect(
        listener.getByRole("button", {
          name: "Remove reminder for Battery storage planning",
          exact: true,
        }),
      ).toHaveAttribute("aria-pressed", "true");
      await listener.screenshot({
        path: `.research/spaces-pilot/directory-${size.width}.png`,
      });
      await openReady(host, `/network/spaces/${scheduled.id}`);
      await host
        .getByRole("button", { name: "Cancel Space", exact: true })
        .click();
      await host
        .getByRole("dialog")
        .getByRole("button", { name: "Cancel Space", exact: true })
        .click();
      await expect(host).toHaveURL(/\/network\/spaces$/);
      expect(
        (await (await host.request.get(`/api/spaces/${scheduled.id}`)).json())
          .status,
      ).toBe("cancelled");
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
        host.getByRole("button", { name: "Unmute microphone", exact: true }),
      ).toBeVisible({ timeout: 45000 });
      const heading = await host
        .getByRole("heading", { name: title, exact: true })
        .boundingBox();
      expect(heading!.y).toBeLessThan(250);
      await expect(host.locator(".sp-speaking-status")).toHaveText("Unmute");
      // Tapping the label itself must toggle audio, just like the icon.
      await host.getByText("Unmute", { exact: true }).click();
      await expect(
        host.getByRole("button", { name: "Mute microphone", exact: true }),
      ).toBeVisible();
      await openReady(listener, "/network/spaces/" + spaceId);
      await listener
        .getByRole("button", { name: "Listen in", exact: true })
        .click();
      await expect(
        listener.getByRole("button", { name: "Request to speak", exact: true }),
      ).toBeVisible({ timeout: 45000 });
      if (size.width < 700) {
        const control = listener.getByRole("button", {
          name: "Request to speak",
          exact: true,
        });
        await expect(control).toBeInViewport();
        // The request control remains usable while reading questions lower down.
        await listener
          .getByRole("button", { name: "Open questions", exact: true })
          .click();
        await expect
          .poll(() =>
            listener.evaluate(() => {
              const input = document.querySelector(".sp-question-compose")!;
              const bar = document.querySelector(".sp-controls")!;
              return (
                bar.getBoundingClientRect().top -
                input.getBoundingClientRect().bottom
              );
            }),
          )
          .toBeGreaterThanOrEqual(0);
        const box = await control.boundingBox();
        expect(box!.y + box!.height).toBeLessThan(size.height - 64);
        await expect(control).toBeInViewport();
      }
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
        .getByRole("button", { name: "Mute Space audio", exact: true })
        .click();
      await expect(
        listener.locator(".sp-audio-elements audio").first(),
      ).toHaveJSProperty("muted", true);
      await listener
        .getByRole("button", { name: "Unmute Space audio", exact: true })
        .click();
      await expect(
        listener.locator(".sp-audio-elements audio").first(),
      ).toHaveJSProperty("muted", false);
      await listener.getByText("Request to speak", { exact: true }).click();
      await expect(listener.locator(".sp-speaking-status")).toHaveText(
        "Cancel request",
      );
      await listener
        .getByRole("button", { name: "Cancel request to speak", exact: true })
        .click();
      await expect(
        listener.getByRole("button", { name: "Request to speak", exact: true }),
      ).toBeVisible();
      await listener
        .getByRole("button", { name: "Request to speak", exact: true })
        .click();
      await expect(
        host.getByRole("button", { name: /1 person wants to speak/ }),
      ).toBeVisible({ timeout: 12000 });
      await host
        .getByRole("button", { name: /1 person wants to speak/ })
        .click();
      await host.screenshot({
        path: `.research/spaces-pilot/requests-${size.width}.png`,
        fullPage: true,
      });
      await host
        .getByRole("button", {
          name: "Invite Jamie Chen to speak",
          exact: true,
        })
        .click();
      await expect(
        host.getByRole("button", {
          name: "Invitation sent to Jamie Chen",
          exact: true,
        }),
      ).toBeDisabled();
      await expect(
        listener.getByRole("button", {
          name: "Accept invitation to speak",
          exact: true,
        }),
      ).toBeVisible({ timeout: 12000 });
      await expect(
        listener.getByRole("button", { name: "Request to speak", exact: true }),
      ).toHaveCount(0);
      await expect(
        listener.getByRole("button", {
          name: "Accept invitation to speak",
          exact: true,
        }),
      ).toBeInViewport();
      await listener.screenshot({
        path: `.research/spaces-pilot/invitation-${size.width}.png`,
        fullPage: true,
      });
      await listener
        .getByRole("button", {
          name: "Decline invitation to speak",
          exact: true,
        })
        .click();
      await expect(
        listener.getByRole("button", { name: "Request to speak", exact: true }),
      ).toBeVisible();
      await expect(
        host.getByRole("button", {
          name: "Invite Jamie Chen to speak",
          exact: true,
        }),
      ).toBeEnabled({ timeout: 12000 });
      await host
        .getByRole("button", {
          name: "Invite Jamie Chen to speak",
          exact: true,
        })
        .click();
      await expect(
        listener.getByRole("button", {
          name: "Accept invitation to speak",
          exact: true,
        }),
      ).toBeVisible({ timeout: 12000 });
      await listener
        .getByRole("button", {
          name: "Accept invitation to speak",
          exact: true,
        })
        .click();
      await expect(
        listener.getByRole("button", {
          name: "Unmute microphone",
          exact: true,
        }),
      ).toBeVisible();
      await expect(listener.locator(".sp-speaking-status")).toHaveText(
        "Unmute",
      );
      await listener
        .getByRole("button", { name: "Unmute microphone", exact: true })
        .click();
      await expect(listener.locator(".sp-speaking-status")).toHaveText("Mute");
      await listener
        .getByRole("button", { name: "Mute microphone", exact: true })
        .click();
      await expect(listener.locator(".sp-speaking-status")).toHaveText(
        "Unmute",
      );
      await listener
        .getByRole("button", { name: "Unmute microphone", exact: true })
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
      // A host can reach End without scrolling, cancel it safely, or leave without ending audio for others.
      const end = host.getByRole("button", {
        name: "End Space for everyone",
        exact: true,
      });
      await expect(end).toBeInViewport();
      await end.click();
      const exit = host.getByRole("dialog", { name: "End this Space?" });
      await expect(exit).toBeVisible();
      await expect(
        exit.getByRole("button", { name: "End for everyone", exact: true }),
      ).toBeInViewport();
      await host.screenshot({
        path: `.research/spaces-pilot/end-dialog-${size.width}.png`,
      });
      await host.keyboard.press("Escape");
      await expect(exit).toHaveCount(0);
      await expect(
        host.getByRole("button", { name: "Mute microphone", exact: true }),
      ).toBeVisible();
      await end.click();
      await exit
        .getByRole("button", { name: "Leave only", exact: true })
        .click();
      await expect(
        host.getByRole("button", { name: "Listen in", exact: true }),
      ).toBeVisible();
      await expect(host.locator(".sp-audio-elements audio")).toHaveCount(0);
      await expect(
        listener.getByRole("button", { name: "Mute microphone", exact: true }),
      ).toBeVisible();
      expect(
        (await (await host.request.get(`/api/spaces/${spaceId}`)).json())
          .status,
      ).toBe("live");
      await host
        .getByRole("button", { name: "Listen in", exact: true })
        .click();
      await expect(host.locator(".sp-speaking-status")).toHaveText("Unmute", {
        timeout: 45000,
      });
      await host
        .getByRole("button", { name: "Unmute microphone", exact: true })
        .click();
      await host
        .getByRole("button", { name: "Minimize Space", exact: true })
        .click();
      await expect(host).toHaveURL(/\/network$/);
      await expect(
        host.getByRole("complementary", { name: "Live Space player" }),
      ).toBeVisible();
      await host
        .getByRole("button", { name: "Expand Space", exact: true })
        .click();
      await expect(
        host.getByRole("region", { name: "Space alongside feed" }),
      ).toBeVisible();
      await expect(
        host.getByRole("button", {
          name: "End Space for everyone",
          exact: true,
        }),
      ).toBeInViewport();
      await host.screenshot({
        path: `.research/spaces-pilot/alongside-${size.width}.png`,
      });
      // Task pages do not render the companion; the global player must stay available.
      if (size.width <= 1180)
        await host
          .getByRole("button", { name: "Minimize Space", exact: true })
          .click();
      await host
        .getByRole("button", { name: /Share an update, ask a question/ })
        .click();
      await expect(host).toHaveURL(/\/network\/compose\//);
      await expect(
        host.getByRole("complementary", { name: "Live Space player" }),
      ).toBeVisible();
      await host
        .getByRole("button", { name: "Expand Space", exact: true })
        .click();
      await expect(host).toHaveURL(new RegExp(`/network/spaces/${spaceId}$`));
      const nav = host.getByRole("navigation", {
        name: size.width > 1000 ? "Main navigation" : "Mobile navigation",
        exact: true,
      });
      await nav.getByRole("link", { name: "Companies", exact: true }).click();
      await expect(
        host.getByRole("complementary", { name: "Live Space player" }),
      ).toBeVisible();
      const mini = host.getByRole("complementary", {
        name: "Live Space player",
      });
      await mini
        .getByRole("button", { name: "Mute microphone", exact: true })
        .click();
      await expect(mini.getByText("UNMUTE", { exact: true })).toBeVisible();
      await mini.getByText("UNMUTE", { exact: true }).click();
      await expect(mini.getByText("MUTE", { exact: true })).toBeVisible();
      await expect(host).toHaveURL(/\/providers$/);
      await host
        .getByRole("button", { name: "Expand Space", exact: true })
        .click();
      await host.getByRole("button", { name: "People", exact: true }).click();
      await host.getByLabel("Manage Jamie Chen").click();
      await host.keyboard.press("Escape");
      await expect(
        host.getByRole("button", { name: "Move to audience", exact: true }),
      ).toBeHidden();
      await host.getByLabel("Manage Jamie Chen").click();
      await host
        .getByRole("button", { name: "Move to audience", exact: true })
        .click();
      await expect(
        listener.getByRole("button", { name: "Request to speak", exact: true }),
      ).toBeVisible({ timeout: 12000 });
      // Hosts can invite a listener directly, without waiting for a raised hand.
      await host
        .getByRole("button", {
          name: "Invite Jamie Chen to speak",
          exact: true,
        })
        .click();
      await expect(
        listener.getByRole("button", {
          name: "Accept invitation to speak",
          exact: true,
        }),
      ).toBeVisible({ timeout: 12000 });
      await listener
        .getByRole("button", {
          name: "Accept invitation to speak",
          exact: true,
        })
        .click();
      await expect(listener.locator(".sp-speaking-status")).toHaveText(
        "Unmute",
      );
      // Ending from the persistent player must close the room for the other browser too.
      await nav.getByRole("link", { name: "Companies", exact: true }).click();
      await host
        .getByRole("button", { name: "End Space for everyone", exact: true })
        .click();
      // A failed end must leave controls and audio intact, and allow a safe retry.
      await host.route(
        `**/api/spaces/${spaceId}/end`,
        async (route) => {
          await route.fulfill({
            status: 503,
            contentType: "application/json",
            body: JSON.stringify({
              error: "Please try ending the Space again.",
            }),
          });
        },
        { times: 1 },
      );
      await host
        .getByRole("dialog")
        .getByRole("button", { name: "End for everyone", exact: true })
        .click();
      await expect(host.getByRole("dialog").getByRole("alert")).toBeVisible();
      await expect(
        host.getByRole("complementary", { name: "Live Space player" }),
      ).toBeVisible();
      expect(
        (await (await host.request.get(`/api/spaces/${spaceId}`)).json())
          .status,
      ).toBe("live");
      await host
        .getByRole("dialog")
        .getByRole("button", { name: "End for everyone", exact: true })
        .click();
      await expect(
        host.getByText("Space ended for everyone.", { exact: true }),
      ).toBeVisible({ timeout: 15000 });
      await expect(
        host.getByRole("complementary", { name: "Live Space player" }),
      ).toHaveCount(0);
      await expect(
        listener.getByRole("heading", {
          name: "This Space has ended.",
          exact: true,
        }),
      ).toBeVisible({ timeout: 15000 });
      await expect(
        listener.getByRole("button", {
          name: "Unmute microphone",
          exact: true,
        }),
      ).toHaveCount(0);
      await expect(listener.locator(".sp-audio-elements audio")).toHaveCount(0);
      expect(
        (
          await listener.request.post(`/api/spaces/${spaceId}/join`, {
            data: {},
          })
        ).status(),
      ).toBe(409);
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
