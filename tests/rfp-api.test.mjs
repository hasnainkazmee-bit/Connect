import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID, randomBytes, createHash } from "node:crypto";
import pg from "pg";
if (
  !process.env.DATABASE_URL ||
  !new URL(process.env.DATABASE_URL).pathname.endsWith("_test")
)
  throw new Error("RFP tests require an isolated database ending in _test.");
const db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const base =
  (process.env.API_TEST_URL || "http://127.0.0.1:4101") + "/api/rfps";
const ids = { companies: [], users: [], rfps: [] };
const fixturePrefix = `RFP ${randomUUID().slice(0, 8)}`;
async function fixture(
  label,
  { demo = false, role = "owner", verified = true, claimed = true } = {},
) {
  const company = randomUUID(),
    user = randomUUID(),
    token = randomBytes(32).toString("hex");
  ids.companies.push(company);
  ids.users.push(user);
  await db.query(
    "INSERT INTO companies(id,name,slug,is_demo,listing_status) VALUES($1,$2,$3,$4,$5)",
    [
      company,
      `${fixturePrefix} ${label}`,
      `rfp-${company}`,
      demo,
      claimed ? "managed" : "unclaimed",
    ],
  );
  await db.query(
    "INSERT INTO users(id,email,name,password_hash,email_verified_at) VALUES($1,$2,$3,'unused test password',CASE WHEN $4 THEN now() ELSE NULL END)",
    [user, `rfp-${user}@example.test`, label, verified],
  );
  await db.query(
    "INSERT INTO memberships(user_id,company_id,role) VALUES($1,$2,$3)",
    [user, company, role],
  );
  await db.query(
    "INSERT INTO sessions(token_hash,user_id,company_id,expires_at) VALUES($1,$2,$3,now()+interval '1 hour')",
    [createHash("sha256").update(token).digest("hex"), user, company],
  );
  const call = async (
    path = "",
    body,
    method = body === undefined ? "GET" : "POST",
  ) => {
    const form = body instanceof FormData;
    const response = await fetch(base + path, {
      method,
      headers: {
        Cookie: `connect_session=${token}`,
        ...(form ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : form ? body : JSON.stringify(body),
    });
    const type = response.headers.get("content-type") || "";
    return {
      status: response.status,
      data: type.includes("application/json")
        ? await response.json()
        : await response.text(),
      headers: response.headers,
    };
  };
  return { company, user, call };
}
const brief = () => ({
  title: `Commercial solar and battery storage ${fixturePrefix}`,
  projectType: "Commercial rooftop",
  description:
    "Install and commission a coordinated solar and storage project.",
  systemSize: "250",
  systemUnit: "kW DC",
  site: "Cleveland, OH",
  scope: ["Construction", "Commissioning"],
  deliverables: [
    { id: "handover", text: "Commissioning results and handover pack" },
  ],
  module: "550W or equivalent",
  inverter: "String inverter",
  storage: "500 kWh LFP",
  access: "Weekday loading dock",
  shutdown: "Coordinate outages",
  interconnection: "480 V",
  fileIds: [],
  mode: "build",
  submission: {
    approach: true,
    team: true,
    schedule: true,
    commercial: true,
    documents: true,
  },
  deadline: "2099-01-18",
  decision: "2099-01-25",
  mobilisation: "2099-02-08",
  clarification: "2099-01-11",
  notes: "Include assumptions.",
  weights: { experience: 40, approach: 35, commercial: 25 },
  visibility: "invite_only",
});
const proposal = () => ({
  approach: "Detailed approach for this installation.",
  team: "Licensed team with relevant project experience.",
  schedule: "Mobilise after contract approval, complete in four weeks.",
  commercial: "Fixed scope price with stated exclusions.",
  fileIds: [],
});
async function upload(
  who,
  id,
  purpose = "brief",
  name = "plan.pdf",
  data = "%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF",
) {
  const body = new FormData();
  body.set("purpose", purpose);
  body.set("file", new Blob([data], { type: "application/pdf" }), name);
  return who.call(`/${id}/files`, body);
}
function ok(result, status = 200) {
  assert.equal(result.status, status, JSON.stringify(result.data));
  return result.data;
}

test("formal RFP API enforces identity, privacy, evidence and transactional selection", async (t) => {
  const owner = await fixture("owner"),
    a = await fixture("provider A"),
    b = await fixture("provider B"),
    stranger = await fixture("stranger"),
    demo = await fixture("demo", { demo: true }),
    member = await fixture("member", { role: "member" }),
    unverified = await fixture("unverified", { verified: false }),
    unclaimed = await fixture("unclaimed", { claimed: false });
  let rfp, af, bf, ap, bp;
  try {
    await t.test("authentication and roles are server enforced", async () => {
      assert.equal((await fetch(base)).status, 200);
      for (const view of ["mine", "saved", "invited"])
        assert.equal((await fetch(`${base}?view=${view}`)).status, 401);
      assert.equal((await fetch(base, {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({brief:brief()})})).status, 401);
      assert.equal((await member.call("", { brief: brief() })).status, 403);
      assert.equal(
        (await owner.call("", { brief: brief(), companyId: a.company })).status,
        400,
      );
      rfp = ok(await owner.call("", { brief: brief() }), 201).rfp;
      ids.rfps.push(rfp.id);
      assert.equal(rfp.company, owner.company);
      assert.equal(rfp.version, 1);
      assert.equal((await stranger.call(`/${rfp.id}`)).status, 404);
      assert.equal(
        (
          await a.call(
            `/${rfp.id}`,
            { expectedVersion: 1, brief: brief() },
            "PATCH",
          )
        ).status,
        404,
      );
    });
    await t.test(
      "persistent upload verifies bytes and enforces ownership",
      async () => {
        assert.equal(
          (await upload(owner, rfp.id, "brief", "fake.pdf", "not a pdf"))
            .status,
          400,
        );
        const file = ok(await upload(owner, rfp.id), 201).file;
        assert.equal(file.type, "application/pdf");
        assert.match(file.url, /^\/api\/rfps\/files\//);
        assert.equal((await stranger.call(`/files/${file.id}`)).status, 404);
        const changed = { ...brief(), fileIds: [file.id] };
        rfp = ok(
          await owner.call(
            `/${rfp.id}`,
            { expectedVersion: 1, brief: changed },
            "PATCH",
          ),
        ).rfp;
        assert.equal(rfp.files[0].name, "plan.pdf");
        assert.equal(
          (
            await owner.call(
              `/${rfp.id}`,
              { expectedVersion: 1, brief: changed },
              "PATCH",
            )
          ).status,
          409,
        );
        const inline = await owner.call(`/files/${file.id}?preview=1`);
        assert.equal(inline.status, 200);
        assert.match(inline.data, /%PDF/);
        assert.match(inline.headers.get("content-disposition"), /^inline/);
      },
    );
    await t.test(
      "publication checks schedule and weights and preserves scope",
      async () => {
        const invalid = {
          ...rfp,
          weights: { experience: 5, approach: 5, commercial: 5 },
        };
        const value = brief();
        value.weights = invalid.weights;
        const draft = ok(await owner.call("", { brief: value }), 201).rfp;
        ids.rfps.push(draft.id);
        assert.equal(
          (
            await owner.call(`/${draft.id}/publish`, {
              expectedVersion: draft.version,
            })
          ).status,
          400,
        );
        rfp = ok(
          await owner.call(`/${rfp.id}/publish`, {
            expectedVersion: rfp.version,
          }),
        ).rfp;
        assert.equal(rfp.status, "open");
        assert.deepEqual(rfp.scope, ["Construction", "Commissioning"]);
        assert.equal(
          (
            await owner.call(
              `/${rfp.id}`,
              { expectedVersion: rfp.version, brief: brief() },
              "PATCH",
            )
          ).status,
          409,
        );
        assert.equal((await stranger.call(`/${rfp.id}`)).status, 404);
      },
    );
    await t.test(
      "invitations exclude ineligible companies and do not leak private briefs",
      async () => {
        const candidates = ok(
          await owner.call(
            `/${rfp.id}/invitation-candidates?q=${encodeURIComponent(fixturePrefix)}`,
          ),
        ).companies.map((c) => c.id);
        assert.ok(candidates.includes(a.company));
        const searched = ok(
          await owner.call(
            `/${rfp.id}/invitation-candidates?q=${encodeURIComponent(fixturePrefix + " provider A")}`,
          ),
        ).companies;
        assert.deepEqual(
          searched.map((c) => c.id),
          [a.company],
        );
        assert.ok(!candidates.includes(owner.company));
        assert.ok(!candidates.includes(demo.company));
        assert.ok(!candidates.includes(unverified.company));
        assert.ok(!candidates.includes(unclaimed.company));
        assert.ok(!candidates.includes(member.company));
        assert.equal(
          (
            await owner.call(`/${rfp.id}/invitations`, {
              companyIds: [a.company, demo.company],
            })
          ).status,
          403,
        );
        assert.equal(
          (await a.call(`/${rfp.id}`)).status,
          404,
          "mixed invitation failure must be atomic",
        );
        ok(
          await owner.call(`/${rfp.id}/invitations`, {
            companyIds: [a.company, b.company],
          }),
        );
        ok(
          await owner.call(`/${rfp.id}/invitations`, {
            companyIds: [a.company],
          }),
        );
        assert.equal(ok(await owner.call(`/${rfp.id}`)).invitations.length, 2);
        assert.equal(ok(await a.call(`/${rfp.id}`)).rfp.invited, true);
        assert.equal((await a.call(`/files/${rfp.files[0].id}`)).status, 200);
        assert.equal(
          (
            await owner.call(
              `/${rfp.id}/proposal`,
              { expectedVersion: 0, proposal: proposal() },
              "PUT",
            )
          ).status,
          403,
        );
      },
    );
    await t.test(
      "responders own their private drafts and cannot attach another company file",
      async () => {
        af = ok(
          await upload(a, rfp.id, "proposal", "a-proposal.pdf"),
          201,
        ).file;
        bf = ok(
          await upload(b, rfp.id, "proposal", "b-proposal.pdf"),
          201,
        ).file;
        assert.equal(
          (await owner.call(`/files/${af.id}`)).status,
          404,
          "owners must not read proposal draft files",
        );
        assert.equal((await b.call(`/files/${af.id}`)).status, 404);
        assert.equal(
          (
            await a.call(
              `/${rfp.id}/proposal`,
              {
                expectedVersion: 0,
                proposal: { ...proposal(), fileIds: [bf.id] },
              },
              "PUT",
            )
          ).status,
          400,
        );
        ap = ok(
          await a.call(
            `/${rfp.id}/proposal`,
            {
              expectedVersion: 0,
              proposal: { ...proposal(), fileIds: [af.id] },
            },
            "PUT",
          ),
        ).proposal;
        assert.equal(ap.company, a.company);
        assert.equal(
          ok(await owner.call(`/${rfp.id}/proposals`)).proposals.length,
          0,
        );
        assert.equal(
          ok(await b.call(`/${rfp.id}/proposals`)).proposals.length,
          0,
        );
        assert.equal(
          (
            await a.call(
              `/${rfp.id}/proposal`,
              { expectedVersion: 0, proposal: proposal() },
              "PUT",
            )
          ).status,
          409,
        );
      },
    );
    await t.test(
      "submitted proposals survive private revisions with immutable audit history",
      async () => {
        ap = ok(
          await a.call(`/${rfp.id}/proposal/submit`, {
            expectedVersion: ap.version,
          }),
        ).proposal;
        assert.equal(ap.revision, 1);
        assert.equal((await owner.call(`/files/${af.id}`)).status, 200);
        assert.equal((await b.call(`/files/${af.id}`)).status, 404);
        ap = ok(
          await a.call(
            `/${rfp.id}/proposal`,
            {
              expectedVersion: ap.version,
              proposal: {
                ...proposal(),
                approach: "Private revised approach",
                fileIds: [af.id],
              },
            },
            "PUT",
          ),
        ).proposal;
        let seen = ok(await owner.call(`/${rfp.id}/proposals`)).proposals[0];
        assert.equal(seen.approach, proposal().approach);
        assert.equal(seen.hasUnsubmittedChanges, false);
        assert.equal(
          (
            await a.call(`/${rfp.id}/proposal/submit`, {
              expectedVersion: ap.version - 1,
            })
          ).status,
          409,
        );
        ap = ok(
          await a.call(`/${rfp.id}/proposal/submit`, {
            expectedVersion: ap.version,
          }),
        ).proposal;
        assert.equal(ap.revision, 2);
        assert.equal(
          ok(await owner.call(`/${rfp.id}/proposals`)).proposals[0].approach,
          "Private revised approach",
        );
        assert.equal(
          ok(
            await a.call(`/${rfp.id}/proposal/submit`, {
              expectedVersion: ap.version,
            }),
          ).proposal.revision,
          2,
          "submit retry must be idempotent",
        );
        assert.equal(
          (
            await db.query(
              "SELECT count(*)::int AS n FROM rfp_proposal_versions WHERE proposal_id=$1",
              [ap.id],
            )
          ).rows[0].n,
          2,
        );
      },
    );
    await t.test(
      "proposal requirements and company blocks are enforced at read and submit",
      async () => {
        bp = ok(
          await b.call(
            `/${rfp.id}/proposal`,
            { expectedVersion: 0, proposal: proposal() },
            "PUT",
          ),
        ).proposal;
        assert.equal(
          (
            await b.call(`/${rfp.id}/proposal/submit`, {
              expectedVersion: bp.version,
            })
          ).status,
          400,
        );
        bp = ok(
          await b.call(
            `/${rfp.id}/proposal`,
            {
              expectedVersion: bp.version,
              proposal: { ...proposal(), fileIds: [bf.id] },
            },
            "PUT",
          ),
        ).proposal;
        bp = ok(
          await b.call(`/${rfp.id}/proposal/submit`, {
            expectedVersion: bp.version,
          }),
        ).proposal;
        await db.query(
          "INSERT INTO blocks(blocker_id,blocked_id) VALUES($1,$2)",
          [owner.company, a.company],
        );
        assert.equal((await a.call(`/${rfp.id}`)).status, 404);
        assert.equal((await a.call(`/files/${af.id}`)).status, 404);
        assert.equal(
          (
            await owner.call(`/${rfp.id}/select`, {
              expectedVersion: rfp.version,
              proposalId: ap.id,
            })
          ).status,
          403,
        );
        await db.query("DELETE FROM blocks WHERE blocker_id=$1", [
          owner.company,
        ]);
      },
    );
    await t.test(
      "concurrent selection chooses exactly one and closes submissions",
      async () => {
        const choices = await Promise.all([
          owner.call(`/${rfp.id}/select`, {
            expectedVersion: rfp.version,
            proposalId: ap.id,
          }),
          owner.call(`/${rfp.id}/select`, {
            expectedVersion: rfp.version,
            proposalId: bp.id,
          }),
        ]);
        assert.deepEqual(choices.map((x) => x.status).sort(), [200, 409]);
        const selected = choices.find((x) => x.status === 200).data.rfp;
        assert.equal(selected.status, "selected");
        assert.equal(
          (
            await a.call(
              `/${rfp.id}/proposal`,
              { expectedVersion: ap.version, proposal: proposal() },
              "PUT",
            )
          ).status,
          409,
        );
        assert.equal(
          (
            await owner.call(`/${rfp.id}/invitations`, {
              companyIds: [stranger.company],
            })
          ).status,
          409,
        );
        const all = ok(await owner.call(`/${rfp.id}/proposals`)).proposals;
        assert.equal(all.filter((p) => p.status === "selected").length, 1);
        assert.equal(all.filter((p) => p.status === "not_selected").length, 1);
      },
    );
    await t.test(
      "saved RFPs persist and notifications target actual company members",
      async () => {
        ok(await a.call(`/${rfp.id}/saved`, { saved: true }, "PUT"));
        assert.ok(
          ok(await a.call("?view=saved")).rfps.some((r) => r.id === rfp.id),
        );
        const notices = (
          await db.query(
            "SELECT * FROM user_notifications WHERE source_kind='rfp' AND source_id=$1",
            [rfp.id],
          )
        ).rows;
        assert.ok(
          notices.some(
            (n) => n.company_id === a.company && n.type === "rfp_invitation",
          ),
        );
        assert.ok(
          notices.some(
            (n) => n.company_id === owner.company && n.type === "rfp_proposal",
          ),
        );
        assert.ok(!notices.some((n) => n.company_id === stranger.company));
      },
    );

    await t.test(
      "response availability reflects verified managed company eligibility",
      async () => {
        const publicBrief = {
          ...brief(),
          visibility: "public",
          submission: { ...brief().submission, documents: false },
        };
        let publicRfp = ok(
          await owner.call("", { brief: publicBrief }),
          201,
        ).rfp;
        ids.rfps.push(publicRfp.id);
        const attached = ok(await upload(owner, publicRfp.id), 201).file;
        const unlinked = ok(await upload(owner, publicRfp.id, "brief", "unpublished.pdf"), 201).file;
        publicRfp = ok(await owner.call(`/${publicRfp.id}`, {expectedVersion:publicRfp.version,brief:{...publicBrief,fileIds:[attached.id]}}, "PATCH")).rfp;
        assert.equal((await fetch(`${base}/${publicRfp.id}`)).status, 404, "Draft brief is private");
        assert.equal((await fetch(`${base}/files/${attached.id}`)).status, 404, "Draft attachment is private");
        publicRfp = ok(
          await owner.call(`/${publicRfp.id}/publish`, {
            expectedVersion: publicRfp.version,
          }),
        ).rfp;
        const anonymousDetail = await (await fetch(`${base}/${publicRfp.id}`)).json();
        assert.equal(anonymousDetail.rfp.title, publicBrief.title);
        assert.equal(anonymousDetail.rfp.canRespond, false);
        assert.equal(anonymousDetail.rfp.canManage, false);
        assert.equal(anonymousDetail.rfp.saved, false);
        assert.deepEqual(anonymousDetail.proposals, []);
        assert.deepEqual(anonymousDetail.invitations, []);
        assert.equal((await fetch(`${base}/files/${attached.id}`)).status, 200);
        assert.equal((await fetch(`${base}/files/${unlinked.id}`)).status, 404, "Unattached files never become public");
        assert.equal((await fetch(`${base}/${rfp.id}`)).status, 404, "Invitation-only RFP stays private");
        assert.equal((await fetch(`${base}/${rfp.id}/workflow`)).status, 404);
        const publicFlow = await (await fetch(`${base}/${publicRfp.id}/workflow`)).json();
        assert.deepEqual(publicFlow.reviews, []);
        assert.equal(publicFlow.deliveryJob, null);
        for (const [route,method] of [["saved","PUT"],["proposal","PUT"],["questions","POST"],["invitations","POST"],["files","POST"]])
          assert.equal((await fetch(`${base}/${publicRfp.id}/${route}`, {method,headers:{"Content-Type":"application/json"},body:"{}"})).status, 401, route);
        const publicList = await (await fetch(`${base}?q=${encodeURIComponent(fixturePrefix)}`)).json();
        assert.ok(publicList.rfps.some(item=>item.id===publicRfp.id));
        assert.ok(!publicList.rfps.some(item=>item.id===rfp.id));
        await db.query("UPDATE companies SET profile_archived_at=now() WHERE id=$1", [owner.company]);
        assert.equal((await fetch(`${base}/${publicRfp.id}`)).status, 404, "Archived company brief is hidden");
        await db.query("UPDATE companies SET profile_archived_at=NULL WHERE id=$1", [owner.company]);
        assert.equal(publicRfp.canRespond, false);
        assert.equal(ok(await a.call(`/${publicRfp.id}`)).rfp.canRespond, true);
        for (const who of [member, unverified, unclaimed])
          assert.equal(
            ok(await who.call(`/${publicRfp.id}`)).rfp.canRespond,
            false,
          );
        assert.equal((await demo.call(`/${publicRfp.id}`)).status, 404);
        const page = ok(
          await a.call(
            `?view=browse&limit=1&page=1&q=${encodeURIComponent(fixturePrefix)}&scope=Construction`,
          ),
        );
        assert.equal(page.rfps.length, 1);
        assert.equal(page.hasMore, true);
        assert.equal(page.page, 1);
        const second = ok(
          await a.call(
            `?view=browse&limit=1&page=2&q=${encodeURIComponent(fixturePrefix)}&scope=Construction`,
          ),
        );
        assert.equal(second.rfps.length, 1);
        assert.notEqual(second.rfps[0].id, page.rfps[0].id);
        assert.equal(
          ok(
            await a.call(
              `?view=browse&q=${encodeURIComponent(fixturePrefix)}&scope=Design`,
            ),
          ).rfps.length,
          0,
        );
      },
    );
  } finally {
    await db.query(
      "DELETE FROM user_notifications WHERE source_kind='rfp' AND source_id=ANY($1::uuid[])",
      [ids.rfps],
    );
    // Circular award references are deferred; remove award pointers before fixture teardown.
    await db.query(
      "UPDATE rfps SET status='closed',selected_proposal_id=NULL,selected_company_id=NULL WHERE id=ANY($1::uuid[])",
      [ids.rfps],
    );
    await db.query("DELETE FROM rfps WHERE id=ANY($1::uuid[])", [ids.rfps]);
    await db.query("DELETE FROM users WHERE id=ANY($1::uuid[])", [ids.users]);
    await db.query("DELETE FROM companies WHERE id=ANY($1::uuid[])", [
      ids.companies,
    ]);
    await db.end();
  }
});
