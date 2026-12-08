import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";
import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test";
import type { RfpBrief, RfpRecord } from "../../apps/api/src/shared/rfp";

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

// These scenarios use the real local API and durable test database. Never run
// fixtures against a production host or a database without the _test suffix.
async function company(
  request: APIRequestContext,
  baseURL: string,
  label: string,
) {
  expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL).hostname);
  const dbURL = new URL(process.env.DATABASE_URL!);
  expect(dbURL.pathname).toMatch(/_test$/);
  const suffix = randomUUID();
  const name = `${label} ${suffix}`;
  const response = await request.post("/api/auth/register", {
    data: {
      name: `${label} owner`,
      companyName: name,
      email: `${suffix}@example.test`,
      password: "RfpBrowserTest123!",
    },
  });
  expect(response.status()).toBe(201);
  const session = await response.json();
  const db = new pg.Pool({ connectionString: dbURL.href });
  try {
    await db.query("UPDATE users SET email_verified_at=now() WHERE id=$1", [
      session.user.id,
    ]);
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
  return { id: session.activeCompanyId as string, name };
}
const future = (days: number) =>
  new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
function brief(title: string): RfpBrief {
  return {
    title,
    projectType: "Commercial solar + storage",
    description:
      "Construction and commissioning of a 250 kW commercial rooftop system.",
    systemSize: "250",
    systemUnit: "kW DC",
    site: "Occupied warehouse · Cleveland, OH",
    scope: ["Construction", "Commissioning"],
    deliverables: [
      { id: randomUUID(), text: "Installation and commissioning plan" },
      { id: randomUUID(), text: "Test results and handover pack" },
    ],
    module: "550 W or equivalent",
    inverter: "String inverter",
    storage: "Not included",
    access: "Loading dock available",
    shutdown: "Coordinate outages with site operations",
    interconnection: "Existing 480 V service",
    fileIds: [],
    mode: "build",
    visibility: "invite_only",
    submission: {
      approach: true,
      team: true,
      schedule: true,
      commercial: true,
      documents: true,
    },
    deadline: future(20),
    decision: future(27),
    mobilisation: future(40),
    clarification: future(10),
    notes: "Include assumptions and exclusions.",
    weights: { experience: 40, approach: 35, commercial: 25 },
  };
}
async function open(page: Page, url: string) {
  await page.goto(url);
  await expect(page.locator("#root")).not.toHaveAttribute("inert", "");
}

test("RFP scope follows the reference field groups and persists a real draft and upload", async ({
  page,
  request,
  baseURL,
}) => {
  await company(request, baseURL!, "RFP project owner");
  await page.context().addCookies((await request.storageState()).cookies);
  await open(page, "/network");
  const networkNavigation = page.locator(".nw-sidebar > nav > button");
  await expect(networkNavigation.nth(0)).toHaveText("Feed");
  await expect(networkNavigation.nth(1)).toHaveText("RFPs");
  await page
    .locator(".nw-sidebar")
    .getByRole("button", { name: "RFPs", exact: true })
    .click();
  await expect(page).toHaveURL(/\/network\/rfps$/);
  await page
    .getByRole("link", { name: "Post an RFP", exact: true })
    .first()
    .click();
  await expect(
    page.getByRole("navigation", { name: "RFP steps" }),
  ).toBeVisible();
  const title = `Warehouse RFP ${randomUUID()}`;
  await page.getByLabel("Project (RFP title)", { exact: true }).fill(title);
  await page.getByLabel(/^Site and location/).fill("Warehouse · Cleveland, OH");
  const created = page.waitForResponse(
    (r) =>
      new URL(r.url()).pathname === "/api/rfps" &&
      r.request().method() === "POST",
  );
  await page
    .getByRole("button", { name: "Continue to scope", exact: true })
    .click();
  const { rfp } = (await (await created).json()) as { rfp: RfpRecord };
  await expect(
    page.getByRole("heading", { name: "Define the scope of work" }),
  ).toBeVisible();
  await expect
    .poll(() => new URL(page.url()).searchParams.get("draft"))
    .toBe(rfp.id);
  await expect
    .poll(() => new URL(page.url()).searchParams.get("step"))
    .toBe("scope");
  await expect(page.locator(".rfp-scope-options label")).toHaveText([
    "Design",
    "Procurement",
    "Construction",
    "Commissioning",
    "O&M",
  ]);
  await page.getByLabel("System size", { exact: true }).fill("250");
  await page
    .getByRole("checkbox", { name: "Construction", exact: true })
    .check();
  await page
    .getByRole("checkbox", { name: "Commissioning", exact: true })
    .check();
  await page
    .getByRole("button", { name: "Add deliverable", exact: true })
    .click();
  await page
    .getByLabel("Deliverable 1", { exact: true })
    .fill("Test results and handover pack");
  await expect(
    page.getByText("Technical requirements", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Site constraints", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Plans and scope documents", { exact: true }),
  ).toBeVisible();
  const photo = await readFile("apps/colabb/public/assets/solar.jpg");
  const uploadRequested = deferred(),
    releaseUpload = deferred();
  const uploadRoute = `**/api/rfps/${rfp.id}/files`;
  // Delay the actual request, then continue it to the real API. No persistence
  // response is fabricated by this transport timing control.
  await page.route(uploadRoute, async (route) => {
    uploadRequested.resolve();
    await releaseUpload.promise;
    await route.continue();
  });
  try {
    await page.getByLabel("Upload files", { exact: true }).setInputFiles({
      name: "roof-site.jpg",
      mimeType: "image/jpeg",
      buffer: photo,
    });
    await uploadRequested.promise;
    await expect(
      page.getByRole("button", { name: "Save draft", exact: true }),
    ).toBeDisabled();
    await expect(
      page.getByRole("button", { name: "Continue to submission", exact: true }),
    ).toBeDisabled();
    await expect(
      page.getByRole("button", {
        name: "Publish & invite proposals",
        exact: true,
      }),
    ).toBeDisabled();
    await expect(
      page.getByLabel("System size", { exact: true }),
    ).toBeDisabled();
  } finally {
    releaseUpload.resolve();
  }
  await expect(
    page.locator(".rfp-files").getByText("roof-site.jpg", { exact: true }),
  ).toBeVisible();
  await page.unroute(uploadRoute);
  const saved = page.waitForResponse(
    (r) =>
      new URL(r.url()).pathname === `/api/rfps/${rfp.id}` &&
      r.request().method() === "PATCH",
  );
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  expect((await saved).ok()).toBeTruthy();
  const persisted = await (await request.get(`/api/rfps/${rfp.id}`)).json();
  expect(persisted.rfp.scope).toEqual(["Construction", "Commissioning"]);
  expect(persisted.rfp.files.map((f: { name: string }) => f.name)).toEqual([
    "roof-site.jpg",
  ]);
  expect((await request.get(persisted.rfp.files[0].url)).ok()).toBeTruthy();
  const resumeUrl = page.url();
  await page.reload();
  await expect(page).toHaveURL(resumeUrl);
  await expect(
    page.getByRole("heading", { name: "Define the scope of work" }),
  ).toBeVisible();
  await expect(page.getByLabel("System size", { exact: true })).toHaveValue(
    "250",
  );
  await expect(
    page.locator(".rfp-files").getByText("roof-site.jpg", { exact: true }),
  ).toBeVisible();
  await open(page, `/network/rfps/${rfp.id}/edit`);
  await expect(
    page.getByLabel("Project (RFP title)", { exact: true }),
  ).toHaveValue(title);
  await page
    .getByRole("button", { name: "Continue to scope", exact: true })
    .click();
  await expect(page.getByLabel("System size", { exact: true })).toHaveValue(
    "250",
  );
  await expect(page.getByLabel("Deliverable 1", { exact: true })).toHaveValue(
    "Test results and handover pack",
  );
  for (const width of [1366, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBeTruthy();
    await expect(page.getByLabel("System size", { exact: true })).toBeVisible();
    await page.screenshot({
      path: test.info().outputPath(`rfp-scope-${width}.png`),
      fullPage: true,
    });
  }
  // Starting another RFP must not reuse the previously loaded record or brief.
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.getByRole("link", { name: "RFPs", exact: true }).click();
  await page
    .getByRole("link", { name: "Post an RFP", exact: true })
    .first()
    .click();
  await expect(page).toHaveURL(/\/network\/rfps\/new$/);
  await expect(
    page.getByLabel("Project (RFP title)", { exact: true }),
  ).toHaveValue("");
});

test("An invitation leads to a private proposal draft, submitted proposal and deliberate company selection", async ({
  page,
  request,
  browser,
  baseURL,
}) => {
  const owner = await company(request, baseURL!, "RFP hiring company");
  const providerContext = await browser.newContext({ baseURL });
  try {
    const provider = await company(
      providerContext.request,
      baseURL!,
      "RFP installation company",
    );
    const draftResponse = await request.post("/api/rfps", {
      data: { brief: brief(`Formal rooftop project ${randomUUID()}`) },
    });
    expect(draftResponse.status()).toBe(201);
    const { rfp: draft } = (await draftResponse.json()) as { rfp: RfpRecord };
    expect(
      (
        await request.post(`/api/rfps/${draft.id}/publish`, {
          data: { expectedVersion: draft.version },
        })
      ).ok(),
    ).toBeTruthy();
    await page.context().addCookies((await request.storageState()).cookies);
    await open(page, `/network/rfps/${draft.id}`);
    await page
      .getByRole("button", { name: "Invite companies", exact: true })
      .click();
    await page
      .getByLabel("Search eligible companies", { exact: true })
      .fill(provider.name);
    await page
      .locator(".rfp-invite-list label")
      .filter({ hasText: provider.name })
      .getByRole("checkbox")
      .check();
    await page
      .getByRole("button", { name: "Invite 1 company", exact: true })
      .click();
    await expect(
      page.getByText("1 invited · 0 proposals", { exact: true }),
    ).toBeVisible();
    const providerPage = await providerContext.newPage();
    await open(providerPage, `/network/rfps/${draft.id}`);
    await providerPage
      .getByRole("tab", { name: "Questions & updates", exact: true })
      .click();
    await providerPage
      .getByLabel("Ask the project owner", { exact: true })
      .fill("Can the warehouse remain occupied during construction?");
    await providerPage
      .getByRole("button", { name: "Send question", exact: true })
      .click();
    await expect(
      providerPage.getByText("Waiting for the project owner’s answer.", {
        exact: true,
      }),
    ).toBeVisible();
    await page.reload();
    await page
      .getByRole("tab", { name: "Questions & updates", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Answer question", exact: true })
      .click();
    await page
      .getByLabel("Your answer", { exact: true })
      .fill(
        "Yes. Coordinate the installation with the warehouse operations team.",
      );
    await page
      .getByRole("checkbox", {
        name: "Share this question and answer with all RFP participants",
        exact: true,
      })
      .check();
    await page
      .getByRole("button", { name: "Save answer", exact: true })
      .click();
    await expect(
      page.getByText("SHARED CLARIFICATION", { exact: false }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Add an addendum", exact: true })
      .click();
    await page
      .getByLabel("Addendum title", { exact: true })
      .fill("Site access confirmation");
    await page
      .getByLabel("What changed?", { exact: true })
      .fill(
        "Work can proceed while the warehouse remains occupied. Include an access and safety plan.",
      );
    await page
      .getByRole("button", { name: "Publish addendum", exact: true })
      .click();
    await expect(
      page.getByRole("heading", {
        name: "Site access confirmation",
        exact: true,
      }),
    ).toBeVisible();
    await providerPage.reload();
    await providerPage
      .getByRole("tab", { name: "Questions & updates", exact: true })
      .click();
    await providerPage
      .getByRole("button", {
        name: "I have read this and all earlier addenda",
        exact: true,
      })
      .click();
    await expect(
      providerPage.getByText("Acknowledged by your company", { exact: true }),
    ).toBeVisible();
    await providerPage
      .getByRole("button", { name: "Prepare a proposal", exact: true })
      .click();
    const response = {
      approach:
        "Install using the supplied roof and electrical drawings. Commission each circuit and provide test records.",
      team: "Our electrical lead and installation team have relevant commercial rooftop experience.",
      schedule:
        "Mobilise within two weeks after agreement, complete in four weeks.",
      commercial:
        "$150,000 fixed price, excluding utility upgrades. Payment milestones to be agreed.",
    };
    await providerPage
      .getByRole("textbox", { name: "Technical approach", exact: true })
      .fill(response.approach);
    await providerPage
      .getByRole("textbox", { name: "Team and experience", exact: true })
      .fill(response.team);
    await providerPage
      .getByRole("textbox", { name: "Delivery schedule", exact: true })
      .fill(response.schedule);
    await providerPage
      .getByRole("textbox", { name: /^Commercial proposal/ })
      .fill(response.commercial);
    const proposalUploadRequested = deferred(),
      releaseProposalUpload = deferred();
    const proposalUploadRoute = `**/api/rfps/${draft.id}/files`;
    await providerPage.route(proposalUploadRoute, async (route) => {
      proposalUploadRequested.resolve();
      await releaseProposalUpload.promise;
      await route.continue();
    });
    try {
      await providerPage
        .getByLabel("Add supporting documents", { exact: true })
        .setInputFiles({
          name: "delivery-plan.pdf",
          mimeType: "application/pdf",
          buffer: Buffer.from("%PDF-1.7\nRFP test delivery plan\n%%EOF"),
        });
      await proposalUploadRequested.promise;
      await expect(
        providerPage.getByRole("button", {
          name: "Save proposal draft",
          exact: true,
        }),
      ).toBeDisabled();
      await expect(
        providerPage.getByRole("button", {
          name: "Submit proposal",
          exact: true,
        }),
      ).toBeDisabled();
    } finally {
      releaseProposalUpload.resolve();
    }
    await expect(
      providerPage.getByText("delivery-plan.pdf", { exact: true }),
    ).toBeVisible();
    await providerPage.unroute(proposalUploadRoute);
    await providerPage
      .getByRole("button", { name: "Save proposal draft", exact: true })
      .click();
    await expect(
      providerPage.getByText(
        "Proposal draft saved. Only your company can see this draft.",
        { exact: true },
      ),
    ).toBeVisible();
    expect(
      (await (await request.get(`/api/rfps/${draft.id}`)).json()).proposals,
    ).toEqual([]);
    await providerPage.reload();
    await providerPage
      .getByRole("button", { name: "Continue proposal", exact: true })
      .click();
    await expect(
      providerPage.getByRole("textbox", {
        name: "Technical approach",
        exact: true,
      }),
    ).toHaveValue(response.approach);
    await expect(
      providerPage.getByRole("textbox", {
        name: "Team and experience",
        exact: true,
      }),
    ).toHaveValue(response.team);
    await expect(
      providerPage.getByRole("textbox", {
        name: "Delivery schedule",
        exact: true,
      }),
    ).toHaveValue(response.schedule);
    await expect(
      providerPage.getByRole("textbox", { name: /^Commercial proposal/ }),
    ).toHaveValue(response.commercial);
    await expect(
      providerPage.getByText("delivery-plan.pdf", { exact: true }),
    ).toBeVisible();
    await providerPage
      .getByRole("button", { name: "Submit proposal", exact: true })
      .click();
    await expect(
      providerPage.getByRole("button", {
        name: "Revise your proposal",
        exact: true,
      }),
    ).toBeVisible();
    await page.reload();
    await page.getByRole("tab", { name: /^Proposals/ }).click();
    await expect(
      page.getByText(response.approach, { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("delivery-plan.pdf", { exact: true }),
    ).toBeVisible();
    await page
      .getByLabel(`experience score for ${provider.name}`, { exact: true })
      .selectOption("8");
    await page
      .getByLabel(`approach score for ${provider.name}`, { exact: true })
      .selectOption("9");
    await page
      .getByLabel(`commercial score for ${provider.name}`, { exact: true })
      .selectOption("7");
    await page
      .getByLabel("Private notes", { exact: true })
      .fill(
        "Relevant occupied-site experience. Confirm the mobilisation plan.",
      );
    await page
      .getByRole("checkbox", { name: "Add to your shortlist", exact: true })
      .check();
    const reviewed = page.waitForResponse(
      (r) => /\/reviews\//.test(r.url()) && r.request().method() === "PUT",
    );
    await page
      .getByRole("button", { name: "Save evaluation", exact: true })
      .click();
    expect((await reviewed).ok()).toBeTruthy();
    await page.reload();
    await page.getByRole("tab", { name: /^Proposals/ }).click();
    await expect(page.getByLabel("Private notes", { exact: true })).toHaveValue(
      "Relevant occupied-site experience. Confirm the mobilisation plan.",
    );
    await expect(page.locator(".rfp-weighted-score")).toContainText("81.0");
    for (const width of [1366, 390]) {
      await page.setViewportSize({ width, height: 900 });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBeTruthy();
      await page.screenshot({
        path: test.info().outputPath(`rfp-review-${width}.png`),
        fullPage: true,
      });
    }
    await page
      .getByRole("button", { name: "Choose company", exact: true })
      .click();
    await expect(
      page.getByRole("heading", {
        name: `Choose ${provider.name}?`,
        exact: true,
      }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Confirm company selection", exact: true })
      .click();
    await expect(
      page
        .locator(".rfp-detail-heading")
        .getByText("Company selected", { exact: true }),
    ).toBeVisible();
    const selected = await (await request.get(`/api/rfps/${draft.id}`)).json();
    expect(selected.rfp.company).toBe(owner.id);
    expect(selected.rfp.selectedCompany).toBe(provider.id);
    expect(selected.rfp.status).toBe("selected");
    await page
      .getByRole("button", { name: "Create delivery draft", exact: true })
      .click();
    const deliveryLink = page.getByRole("link", {
      name: "Open delivery draft",
      exact: true,
    });
    await expect(deliveryLink).toBeVisible();
    const deliveryUrl = await deliveryLink.getAttribute("href");
    expect(deliveryUrl).toMatch(/^\/jobs\/[0-9a-f-]+\/edit$/);
    await deliveryLink.click();
    await expect(
      page.getByText("Delivery draft from your selected proposal.", {
        exact: false,
      }),
    ).toBeVisible();
    await providerPage.reload();
    await expect(
      providerPage.getByText("This RFP is no longer accepting proposals.", {
        exact: true,
      }),
    ).toBeVisible();
  } finally {
    await providerContext.close();
  }
});
