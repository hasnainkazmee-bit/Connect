import { test, expect } from "@playwright/test";
import { randomUUID, randomBytes, createHash } from "node:crypto";
import pg from "pg";
import sharp from "sharp";

const db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
let user: string,
  company: string,
  post: string,
  token: string,
  username: string;
const name = "Alex Morgan",
  companyName = "Profile Test Solar";
test.beforeEach(async ({ context, baseURL }) => {
  expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL!).hostname);
  expect(new URL(process.env.DATABASE_URL!).pathname).toMatch(/_test$/);
  user = randomUUID();
  company = randomUUID();
  post = randomUUID();
  token = randomBytes(32).toString("hex");
  username = "member-" + company.slice(0, 8);
  await db.query(
    "INSERT INTO users(id,email,name,password_hash,email_verified_at,onboarding_completed_at) VALUES($1,$2,$3,'not-a-login',now(),now())",
    [user, `${user}@profiles.test`, name],
  );
  await db.query(
    "INSERT INTO companies(id,slug,username,name,listing_status) VALUES($1,$2,$2,$3,'managed')",
    [company, username, companyName],
  );
  await db.query(
    "INSERT INTO memberships(user_id,company_id,role,title) VALUES($1,$2,'member','Installer')",
    [user, company],
  );
  await db.query(
    "INSERT INTO sessions(token_hash,user_id,company_id,expires_at) VALUES($1,$2,$3,now()+interval '1 hour')",
    [createHash("sha256").update(token).digest("hex"), user, company],
  );
  await db.query(
    "INSERT INTO network_posts(id,client_id,request_hash,author_id,company_id,kind,title,body,status) VALUES($1,$1,'member-test',$2,$3,'post','','Our team completed a rooftop installation in Ohio.','published')",
    [post, user, company],
  );
  await db.query(
    "INSERT INTO network_comments(post_id,author_id,company_id,client_id,request_hash,body) VALUES($1,$2,$3,$4,'member-comment','Happy to answer questions about the installation.')",
    [post, user, company, randomUUID()],
  );
  await context.addCookies([
    {
      name: "connect_session",
      value: token,
      url: baseURL!,
      httpOnly: true,
      sameSite: "Lax",
    },
  ]);
});
test.afterEach(async () => {
  await db.query("DELETE FROM network_posts WHERE id=$1", [post]);
  await db.query("DELETE FROM companies WHERE id=$1", [company]);
  await db.query("DELETE FROM users WHERE id=$1", [user]);
});
test.afterAll(async () => db.end());

test("member edits their own profile and selects exactly what a visitor can see", async ({
  page,
  browser,
  baseURL,
}) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  const handle = "alex_" + user.slice(0,8);
  await page.goto("/account/profile");
  const handleField = page.getByLabel("Username", { exact: true });
  await expect(handleField).toBeEditable();
  const oldHandle = await handleField.inputValue();
  await handleField.fill(handle);
  await expect(page.locator("#member-username-hint")).toHaveText("You can change your username once every 30 days.");
  await expect(
    page.getByRole("heading", { name: "Your profile", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("checkbox", { name: "Make my profile public" }),
  ).toBeChecked();
  await page.getByRole("checkbox", { name: "Show profile photo publicly" }).uncheck();
  await page.getByRole("checkbox", { name: "Show LinkedIn publicly" }).uncheck();
  await page
    .getByLabel("Bio", { exact: true })
    .fill(
      "I help solar teams take commercial projects from plans to commissioning.",
    );
  await page
    .getByLabel("LinkedIn", { exact: true })
    .fill("linkedin.com/in/alex-morgan");
  await page.getByLabel(companyName, { exact: true }).fill("Project manager");
  await page.getByLabel("Profile photo", { exact: true }).setInputFiles({
    name: "profile.png",
    mimeType: "image/png",
    buffer: await sharp({
      create: { width: 160, height: 160, channels: 3, background: "#ff6b00" },
    })
      .png()
      .toBuffer(),
  });
  await page.getByRole("checkbox", { name: "Make my profile public" }).check();
  await page.getByRole("checkbox", { name: "Show bio publicly" }).check();
  await page
    .getByRole("checkbox", { name: `Show ${companyName} and role publicly` })
    .check();
  const preview = page.getByRole("complementary", { name: "Public preview" });
  await expect(preview).toContainText("Project manager");
  await expect(preview.locator("img")).toHaveCount(0);
  await expect(preview.getByRole("link", { name: /LinkedIn/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Save profile", exact: true }).click();
  await expect(
    page.getByText("Profile and privacy settings saved."),
  ).toBeVisible();
  await expect(handleField).not.toBeEditable();
  await expect(page.locator("#member-username-hint time")).toBeVisible();
  expect((await page.request.get("/people/" + oldHandle)).status()).toBe(404);
  await page.screenshot({
    path: "test-results/member-profile-desktop.png",
    fullPage: true,
  });
  await page.reload();
  await expect(handleField).toHaveValue(handle);
  await expect(handleField).not.toBeEditable();
  await expect(page.getByLabel("Bio", { exact: true })).toHaveValue(
    /commercial projects/,
  );
  await expect(
    page.getByRole("checkbox", { name: "Show profile photo publicly" }),
  ).not.toBeChecked();
  const guest = await browser.newContext(),
    visitor = await guest.newPage();
  try {
    await visitor.goto(`${baseURL}/people/${user}`);
    await expect(
      visitor.getByRole("heading", { name, exact: true }),
    ).toBeVisible();
    await expect(
      visitor.getByText("Project manager at", { exact: false }),
    ).toBeVisible();
    await expect(visitor.locator(".member-public-card img")).toHaveCount(0);
    await expect(
      visitor.getByRole("link", { name: /Connect on LinkedIn/ }),
    ).toHaveCount(0);
    const profile = (
      await (await page.request.get("/api/account/profile")).json()
    ).profile;
    expect((await visitor.request.get(profile.photo_url)).status()).toBe(404);
    await page
      .getByRole("checkbox", { name: "Show profile photo publicly" })
      .check();
    await page
      .getByRole("checkbox", { name: "Show LinkedIn publicly" })
      .check();
    await page
      .getByRole("button", { name: "Save profile", exact: true })
      .click();
    await expect(
      page.getByText("Profile and privacy settings saved."),
    ).toBeVisible();
    await visitor.reload();
    await expect(visitor.locator(".member-public-card img")).toBeVisible();
    await expect(
      visitor.getByRole("link", { name: /Connect on LinkedIn/ }),
    ).toHaveAttribute("href", "https://www.linkedin.com/in/alex-morgan");
    await visitor.goto(`${baseURL}/${username}#team`);
    const publicTeam = visitor.locator("#team");
    await expect(publicTeam.getByRole("link", { name, exact: true }))
      .toHaveAttribute("href", `/people/${handle}`);
    await expect(publicTeam.locator(".pp-person-avatar img"))
      .toHaveAttribute("src", profile.photo_url);
    for (const width of [1366, 390]) {
      await visitor.setViewportSize({ width, height: 900 });
      await expect(publicTeam.locator(".pp-person-avatar img")).toBeVisible();
      expect(await publicTeam.locator("img").evaluate(
        (img: HTMLImageElement) => img.complete && img.naturalWidth > 0,
      )).toBe(true);
      expect(await visitor.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      )).toBe(true);
    }
    await publicTeam.getByRole("link", { name, exact: true }).click();
    await expect(visitor).toHaveURL(`${baseURL}/people/${handle}`);
    await visitor.goto(`${baseURL}/${username}/posts/${post}`);
    await expect(
      visitor
        .locator(".nw-post-author")
        .getByRole("link", { name, exact: true }),
    ).toHaveAttribute("href", `/people/${handle}`);
    const postPayload = await (
      await visitor.request.get(`/api/network-v2/posts/${post}`)
    ).json();
    expect(JSON.stringify(postPayload)).toContain(profile.photo_url);
    expect(JSON.stringify(postPayload)).not.toContain(`${user}@profiles.test`);
    await expect(
      visitor.locator(".nw-comment").getByRole("link", { name, exact: true }),
    ).toHaveAttribute("href", `/people/${handle}`);
    await expect(visitor.locator(".nw-comment-avatar img")).toBeVisible();
    await page
      .getByRole("checkbox", { name: "Make my profile public" })
      .uncheck();
    await page
      .getByRole("button", { name: "Save profile", exact: true })
      .click();
    await expect(
      page.getByText("Profile and privacy settings saved."),
    ).toBeVisible();
    await visitor.reload();
    await expect(
      visitor
        .locator(".nw-post-author")
        .getByRole("link", { name, exact: true }),
    ).toHaveCount(0);
    await expect(
      visitor.locator(".nw-comment").getByRole("link", { name, exact: true }),
    ).toHaveCount(0);
    await expect(visitor.locator(".nw-comment-avatar img")).toHaveCount(0);
    expect((await visitor.request.get(profile.photo_url)).status()).toBe(404);
    await visitor.goto(`${baseURL}/${username}#team`);
    await expect(visitor.locator("#team .pp-person")).toHaveCount(0);
    await expect(visitor.locator("#team")).toContainText(
      "No team members have shared a public profile yet.",
    );
    await visitor.goto(`${baseURL}/people/${user}`);
    await expect(
      visitor.getByRole("heading", { name: "Profile unavailable" }),
    ).toBeVisible();
  } finally {
    await guest.close();
  }
  expect(
    (
      await db.query(
        "SELECT role FROM memberships WHERE user_id=$1 AND company_id=$2",
        [user, company],
      )
    ).rows[0].role,
  ).toBe("member");
});

test("profile editing fits mobile and protects unsaved work", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/account/profile");
  await page
    .getByLabel("Bio", { exact: true })
    .fill("Residential solar installation across Ohio.");
  await page.getByRole("checkbox", { name: "Make my profile public" }).check();
  await page.getByRole("checkbox", { name: "Show bio publicly" }).check();
  await page.getByRole("button", { name: "Save profile", exact: true }).click();
  await expect(
    page.getByText("Profile and privacy settings saved."),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "test-results/member-profile-mobile.png",
    fullPage: true,
  });
  await page.getByLabel("Bio", { exact: true }).fill("Unsaved change");
  await page.getByRole("link", { name: /Account & security/ }).click();
  await expect(
    page.getByRole("heading", { name: "You have unsaved changes." }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Keep editing", exact: true }).click();
  await expect(page.getByLabel("Bio", { exact: true })).toHaveValue(
    "Unsaved change",
  );
});

test("individuals without a company can set up a personal profile", async ({
  page,
}) => {
  await db.query("DELETE FROM memberships WHERE user_id=$1", [user]);
  await db.query("UPDATE sessions SET company_id=NULL WHERE user_id=$1", [
    user,
  ]);
  await db.query("UPDATE users SET account_type='individual' WHERE id=$1", [
    user,
  ]);
  await page.goto("/account/profile");
  await expect(
    page.getByRole("heading", { name: "Your profile", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Find or join your company" }),
  ).toBeVisible();
  await page
    .getByLabel("Bio", { exact: true })
    .fill("Learning about the solar industry.");
  await page.getByRole("button", { name: "Save profile", exact: true }).click();
  await expect(
    page.getByText("Profile and privacy settings saved."),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Bio", { exact: true })).toHaveValue(
    "Learning about the solar industry.",
  );
});
