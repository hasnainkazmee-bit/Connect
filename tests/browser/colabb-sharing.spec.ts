import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import pg from "pg";

const db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const suffix = randomUUID().slice(0, 8),
  company = randomUUID(),
  other = randomUUID(),
  user = randomUUID();
const project = randomUUID(),
  thinProject = randomUUID(),
  post = randomUUID();
const username = `share-${suffix}`,
  oldUsername = `share-old-${suffix}`;
const postPath = `/${username}-other/posts/${post}`;
const projectPath = `/${username}/projects/${project}`;
const overview =
  "Commercial solar installation and electrical work for businesses in Ohio. The team provides site planning, installation, commissioning and maintenance.";
const description =
  "Installed and commissioned a 250 kW rooftop solar system in Cleveland. The team completed the electrical scope, coordinated access and delivered monitoring and handover documentation. <script>privateInjection()</script>";
const schemas = (html: string) =>
  JSON.parse(
    html.match(
      /<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/,
    )![1],
  )["@graph"];
test.beforeAll(async ({ baseURL }) => {
  expect(["localhost", "127.0.0.1", "[::1]"]).toContain(
    new URL(baseURL!).hostname,
  );
  if (
    !process.env.DATABASE_URL ||
    !new URL(process.env.DATABASE_URL).pathname.endsWith("_test")
  )
    throw Error("Isolated test database required");
  await db.query(
    "INSERT INTO users(id,email,name,password_hash) VALUES($1,$2,'Company Contributor','not-a-login')",
    [user, `share-${suffix}@example.test`],
  );
  for (const [id, name, status] of [
    [company, username, "unclaimed"],
    [other, `${username}-other`, "managed"],
  ]) {
    await db.query(
      "INSERT INTO companies(id,slug,username,name,description,location,logo_url,listing_status) VALUES($1,$2,$2,$3,$4,'Cleveland, OH','/brand/colabb-logo.png',$5)",
      [id, name, `Sharing Company ${name}`, overview, status],
    );
    await db.query(
      "INSERT INTO provider_profiles(company_id) VALUES($1) ON CONFLICT DO NOTHING",
      [id],
    );
  }
  await db.query(
    "INSERT INTO company_username_history(username,company_id) VALUES($1,$2)",
    [oldUsername, company],
  );
  await db.query(
    "INSERT INTO company_username_history(username,company_id) VALUES($1,$2)",
    [oldUsername + "-other", other],
  );
  await db.query(
    "INSERT INTO memberships(user_id,company_id,role) VALUES($1,$2,'owner')",
    [user, other],
  );
  await db.query(
    "INSERT INTO projects(id,company_id,name,description,location,size,completed_year,image_url) VALUES($1,$2,'Warehouse solar installation',$3,'Cleveland, OH','250 kW DC',2026,'/brand/colabb-social-preview.png'),($4,$2,'New project','','','','2026','')",
    [project, company, description, thinProject],
  );
  await db.query(
    "INSERT INTO network_posts(id,client_id,request_hash,author_id,company_id,kind,title,body,status) VALUES($1,$1,'share-fixture',$2,$3,'post','','Our latest commercial rooftop installation.','published')",
    [post, user, other],
  );
});
test.afterAll(async () => {
  await db.query("DELETE FROM network_posts WHERE id=$1", [post]);
  await db.query("DELETE FROM companies WHERE id=ANY($1::uuid[])", [
    [company, other],
  ]);
  await db.query("DELETE FROM users WHERE id=$1", [user]);
  await db.end();
});

test("post URLs belong to their company and old links permanently redirect", async ({
  request,
  baseURL,
  page,
}) => {
  const response = await request.get(postPath),
    html = await response.text();
  expect(response.status()).toBe(200);
  expect(html).toContain(`rel="canonical" href="${baseURL}${postPath}"`);
  expect(html).toContain(`property="og:url" content="${baseURL}${postPath}"`);
  expect(
    schemas(html).find((v: any) => v["@type"] === "WebPage").mainEntity.url,
  ).toBe(baseURL + postPath);
  for (const path of [
    `/network/posts/${post}`,
    `/${oldUsername}-other/posts/${post}`,
    `/${other}/posts/${post}`,
    `/${username.toUpperCase()}-OTHER/posts/${post}`,
    `${postPath}/comments`,
    `${postPath}/comments/page/1`,
  ]) {
    const alias = await request.get(path + "?utm_source=email&comments=1", {
      maxRedirects: 0,
    });
    expect(alias.status(), path).toBe(301);
    expect(alias.headers().location, path).toBe(
      postPath + "?utm_source=email&comments=1",
    );
  }
  for (const route of [
    `/${username}/posts/${post}`,
    `/${username}-other/posts/${randomUUID()}`,
  ]) {
    const result = await request.get(route);
    expect(result.status()).toBe(404);
    expect(await result.text()).not.toContain(
      "Our latest commercial rooftop installation.",
    );
  }
  for (const key of [username + "-other", oldUsername + "-other", other]) {
    expect(
      (
        await request.get(`/api/network-v2/posts/${post}`, {
          params: { company: key },
        })
      ).status(),
    ).toBe(200);
  }
  expect(
    (
      await request.get(`/api/network-v2/posts/${post}`, {
        params: { company: username },
      })
    ).status(),
  ).toBe(404);
  const sitemap = await (await request.get("/sitemap.xml")).text();
  expect(sitemap).toContain(baseURL + postPath);
  expect(sitemap).not.toContain(`/network/posts/${post}`);
  for (const path of ["/network", "/network/posts", "/network/feed.xml"]) {
    expect(await (await request.get(path)).text()).toContain(postPath);
  }
  await page.goto(`/network/posts/${post}?comment=${post}`);
  await expect(page).toHaveURL(baseURL + postPath + `?comment=${post}`);
  await expect(page.locator(".nw-post-detail")).toBeVisible();
  await expect(
    page
      .getByRole("navigation", { name: "Main navigation" })
      .getByRole("link", { name: "Home", exact: true }),
  ).toHaveClass(/active/);
  await page.goto(`/${username}/posts/${post}`);
  await expect(page.getByRole("alert")).toContainText("not available");
  await expect(page.locator(".nw-post-detail")).toHaveCount(0);
});

test("public portfolio pages have clean canonicals, real project previews and schema, and crawlable profile links", async ({
  request,
  baseURL,
}) => {
  const response = await request.get(projectPath),
    html = await response.text();
  expect(response.status()).toBe(200);
  expect(html).toContain(`rel="canonical" href="${baseURL}${projectPath}"`);
  expect(html).toContain(
    'name="robots" content="index,follow,max-image-preview:large"',
  );
  expect(html).toContain(
    'property="og:image" content="' +
      baseURL +
      '/brand/colabb-social-preview.png"',
  );
  expect(html).toContain("250 kW DC");
  expect(html).not.toContain("<script>privateInjection()");
  const entity = schemas(html).find(
    (v: any) => v["@type"] === "WebPage",
  ).mainEntity;
  expect(entity["@type"]).toBe("CreativeWork");
  expect(entity.genre).toBe("Company project case study");
  expect(entity.author.url).toBe(baseURL + "/" + username);
  expect(entity.datePublished).toBeUndefined();
  expect(await (await request.get("/" + username)).text()).toContain(
    `href="${projectPath}"`,
  );
  const sitemap = await (await request.get("/sitemap.xml")).text();
  expect(sitemap).toContain(baseURL + projectPath);
  expect(sitemap).not.toContain(thinProject);
  expect(
    await (await request.get(`/${username}/projects/${thinProject}`)).text(),
  ).toContain('name="robots" content="noindex,follow"');
  for (const alias of [oldUsername, company]) {
    const r = await request.get(`/${alias}/projects/${project}`, {
      maxRedirects: 0,
    });
    expect(r.status()).toBe(301);
    expect(r.headers().location).toBe(projectPath);
  }
  for (const path of [
    `/${username}-other/projects/${project}`,
    `/${username}/projects/not-a-uuid`,
    `/${username}/projects/${randomUUID()}`,
  ])
    expect((await request.get(path)).status()).toBe(404);
});

test("claim links preview the selected company and keep ownership actions out of search", async ({
  request,
  baseURL,
}) => {
  const page = await request.get(`/claim/${username}`),
    html = await page.text();
  expect(page.status()).toBe(200);
  expect(html).toContain(`rel="canonical" href="${baseURL}/claim/${username}"`);
  expect(html).toContain(`Claim Sharing Company ${username} on Colabb`);
  expect(html).toContain('name="robots" content="noindex,follow"');
  expect(html).toContain(
    `property="og:image" content="${baseURL}/brand/colabb-logo.png"`,
  );
  expect((await request.get("/brand/colabb-logo.png")).status()).toBe(200);
  expect(
    schemas(html).find((v: any) => v["@type"] === "WebPage").about.url,
  ).toBe(baseURL + "/" + username);
  expect(
    await (await request.get(`/claim/${username}-other`)).text(),
  ).toContain(`Join Sharing Company ${username}-other on Colabb`);
  const alias = await request.get(`/claim/${oldUsername}`, { maxRedirects: 0 });
  expect(alias.status()).toBe(301);
  expect(alias.headers().location).toBe(`/claim/${username}`);
  expect((await request.get(`/claim/not-a-company-${suffix}`)).status()).toBe(
    404,
  );
  expect(await (await request.get("/claim")).text()).toContain(
    'name="robots" content="index,follow,max-image-preview:large"',
  );
  const sitemap = await (await request.get("/sitemap.xml")).text();
  expect(sitemap).toContain(`${baseURL}/claim</loc>`);
  expect(sitemap).not.toContain(`${baseURL}/claim/${username}`);
  expect(await (await request.get("/robots.txt")).text()).not.toContain(
    "Disallow: /claim",
  );
});

test("archiving, demo flags and removal revoke public project and claim pages", async ({
  request,
}) => {
  for (const [column, value] of [
    ["profile_archived_at", new Date().toISOString()],
    ["is_demo", true],
  ] as const) {
    await db.query(`UPDATE companies SET ${column}=$1 WHERE id=$2`, [
      value,
      company,
    ]);
    try {
      for (const path of [projectPath, `/claim/${username}`]) {
        const response = await request.get(path);
        expect(response.status()).toBe(404);
        expect(await response.text()).not.toContain(
          "Warehouse solar installation",
        );
        const metadata = await (
          await request.get("/api/public-page", { params: { path } })
        ).json();
        expect(metadata.status).toBe(404);
        expect(metadata.metadata.schema).toBeNull();
      }
      expect(
        (await request.get(`/api/companies/${username}/claim`)).status(),
      ).toBe(404);
      expect(await (await request.get("/sitemap.xml")).text()).not.toContain(
        projectPath,
      );
    } finally {
      await db.query(`UPDATE companies SET ${column}=$1 WHERE id=$2`, [
        column === "is_demo" ? false : null,
        company,
      ]);
    }
  }
  const removed = randomUUID();
  await db.query(
    "INSERT INTO projects(id,company_id,name,description) VALUES($1,$2,'Temporary project',$3)",
    [removed, company, overview],
  );
  expect((await request.get(`/${username}/projects/${removed}`)).status()).toBe(
    200,
  );
  await db.query("DELETE FROM projects WHERE id=$1", [removed]);
  expect((await request.get(`/${username}/projects/${removed}`)).status()).toBe(
    404,
  );
});

test("guests can share posts, profiles, projects and claim pages without signing in", async ({
  page,
  baseURL,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: undefined,
    });
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (value: string) => {
          (window as any).copiedLink = value;
        },
      },
    });
  });
  const cases = [
    { path: postPath, label: "Share post" },
    { path: `/${username}`, label: "Share company profile" },
    { path: projectPath, label: "Share project" },
    { path: `/claim/${username}`, label: "Share claim page" },
  ];
  for (const c of cases) {
    await page.goto(c.path + "?utm_source=test");
    await page.getByRole("button", { name: c.label, exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Share link", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("textbox", { name: "Share link", exact: true }),
    ).toHaveValue(baseURL + c.path);
    await page.getByRole("button", { name: "Copy link", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Copied", exact: true }),
    ).toBeVisible();
    expect(await page.evaluate(() => (window as any).copiedLink)).toBe(
      baseURL + c.path,
    );
  }
  for (const width of [390, 1366]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(projectPath);
    await expect(page.locator("#colabb-startup")).toBeHidden();
    await expect(
      page.getByRole("heading", {
        name: "Warehouse solar installation",
        exact: true,
      }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth + 1,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `test-results/sharing-project-${width}.png`,
      fullPage: true,
    });
  }
});

test("mobile sharing opens the native share sheet and copy fallback remains usable", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: async (data: any) => {
        (window as any).sharedData = data;
      },
    });
  });
  await page.goto(projectPath);
  await page
    .getByRole("button", { name: "Share project", exact: true })
    .click();
  await expect
    .poll(() => page.evaluate(() => (window as any).sharedData?.url))
    .toBe(baseURL + projectPath);
  await page.evaluate(() => {
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: undefined,
    });
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async () => {
          throw new Error("blocked");
        },
      },
    });
  });
  await page
    .getByRole("button", { name: "Share project", exact: true })
    .click();
  await page.getByRole("button", { name: "Copy link", exact: true }).click();
  await expect(
    page.getByText("Copy the selected link to share it."),
  ).toBeVisible();
  await expect(
    page.getByRole("textbox", { name: "Share link", exact: true }),
  ).toBeFocused();
  await context.close();
});
