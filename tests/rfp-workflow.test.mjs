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
  return { company, user, call, cookie: `connect_session=${token}` };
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

test("RFP workflow keeps clarifications, reviews and delivery private", async (t) => {
  const owner = await fixture("workflow owner"),
    a = await fixture("workflow A"),
    b = await fixture("workflow B"),
    stranger = await fixture("workflow outsider");
  let rfp, ap;
  try {
    rfp = ok(
      await owner.call("", {
        brief: {
          ...brief(),
          submission: {
            approach: true,
            team: true,
            schedule: true,
            commercial: true,
            documents: false,
          },
        },
      }),
      201,
    ).rfp;
    ids.rfps.push(rfp.id);
    rfp = ok(
      await owner.call(`/${rfp.id}/publish`, { expectedVersion: rfp.version }),
    ).rfp;
    ok(
      await owner.call(`/${rfp.id}/invitations`, {
        companyIds: [a.company, b.company],
      }),
    );
    await t.test(
      "private questions stay scoped, shared answers hide the questioner's company",
      async () => {
        assert.equal((await stranger.call(`/${rfp.id}/workflow`)).status, 404);
        const id = randomUUID();
        ok(
          await a.call(`/${rfp.id}/questions`, {
            id,
            question: "Can the warehouse remain occupied during installation?",
          }),
          201,
        );
        ok(
          await a.call(`/${rfp.id}/questions`, {
            id,
            question: "An idempotent retry must not duplicate this question.",
          }),
          201,
        );
        assert.equal(
          ok(await b.call(`/${rfp.id}/workflow`)).questions.length,
          0,
        );
        let qs = ok(await owner.call(`/${rfp.id}/workflow`)).questions;
        assert.equal(qs.length, 1);
        assert.equal(
          (
            await b.call(
              `/${rfp.id}/questions/${id}`,
              { expectedVersion: 1, answer: "No", shared: true },
              "PATCH",
            )
          ).status,
          403,
        );
        ok(
          await owner.call(
            `/${rfp.id}/questions/${id}`,
            {
              expectedVersion: 1,
              answer: "Yes. Coordinate access with the facilities manager.",
              shared: true,
            },
            "PATCH",
          ),
        );
        const shared = ok(await b.call(`/${rfp.id}/workflow`)).questions[0];
        assert.equal(shared.company_name, null);
        assert.equal(shared.shared, true);
        assert.equal(
          (
            await owner.call(
              `/${rfp.id}/questions/${id}`,
              { expectedVersion: 1, answer: "stale", shared: false },
              "PATCH",
            )
          ).status,
          409,
        );
      },
    );
    await t.test("addenda require acknowledgment and notify once", async () => {
      const aid = randomUUID(),
        body = {
          id: aid,
          expectedVersion: rfp.version,
          title: "Access arrangements",
          body: "Use the west entrance and keep the east loading bay operational.",
          deadline: "2099-01-19",
        };
      ok(await owner.call(`/${rfp.id}/addenda`, body), 201);
      ok(await owner.call(`/${rfp.id}/addenda`, body), 201);
      rfp = ok(await owner.call(`/${rfp.id}`)).rfp;
      assert.equal(rfp.deadline, "2099-01-19");
      const w = ok(await a.call(`/${rfp.id}/workflow`));
      assert.equal(w.addenda.length, 1);
      assert.equal(w.addenda[0].acknowledged, false);
      ap = ok(
        await a.call(
          `/${rfp.id}/proposal`,
          { expectedVersion: 0, proposal: proposal() },
          "PUT",
        ),
      ).proposal;
      assert.equal(
        (
          await a.call(`/${rfp.id}/proposal/submit`, {
            expectedVersion: ap.version,
          })
        ).status,
        409,
      );
      assert.equal(
        (await a.call(`/${rfp.id}/acknowledgements`, { version: 2 })).status,
        409,
      );
      ok(await a.call(`/${rfp.id}/acknowledgements`, { version: 1 }));
      ap = ok(
        await a.call(`/${rfp.id}/proposal/submit`, {
          expectedVersion: ap.version,
        }),
      ).proposal;
      assert.equal(
        ok(await a.call(`/${rfp.id}/workflow`)).addenda[0].acknowledged,
        true,
      );
      const mail = await db.query(
        "SELECT recipient_user_id FROM email_outbox WHERE rfp_id=$1 AND event_key=$2",
        [rfp.id, `rfp-addendum:${aid}`],
      );
      assert.deepEqual(
        mail.rows.map((r) => r.recipient_user_id).sort(),
        [a.user, b.user].sort(),
      );
    });
    await t.test(
      "evaluations are private to each reviewer and tied to the submitted revision",
      async () => {
        const evaluation = {
          expectedVersion: 0,
          proposalRevision: ap.revision,
          experience: 8,
          approach: 7,
          commercial: 6,
          notes: "Private scoring notes",
          shortlisted: true,
        };
        ok(await owner.call(`/${rfp.id}/reviews/${ap.id}`, evaluation, "PUT"));
        assert.equal(ok(await a.call(`/${rfp.id}/workflow`)).reviews.length, 0);
        const review = ok(await owner.call(`/${rfp.id}/workflow`)).reviews[0];
        assert.equal(Number(review.score), 71.5);
        assert.equal(review.notes, evaluation.notes);
        assert.equal(
          (await owner.call(`/${rfp.id}/reviews/${ap.id}`, evaluation, "PUT"))
            .status,
          409,
        );
        ap = ok(
          await a.call(
            `/${rfp.id}/proposal`,
            {
              expectedVersion: ap.version,
              proposal: {
                ...proposal(),
                approach: "A revised installation approach with phased access.",
              },
            },
            "PUT",
          ),
        ).proposal;
        ap = ok(
          await a.call(`/${rfp.id}/proposal/submit`, {
            expectedVersion: ap.version,
          }),
        ).proposal;
        assert.equal(
          (
            await owner.call(`/${rfp.id}/select`, {
              expectedVersion: rfp.version,
              proposalId: ap.id,
              proposalRevision: 1,
            })
          ).status,
          409,
        );
        assert.equal(
          (
            await owner.call(
              `/${rfp.id}/reviews/${ap.id}`,
              { ...evaluation, expectedVersion: 1 },
              "PUT",
            )
          ).status,
          409,
        );
      },
    );
    await t.test(
      "selection creates one private draft and never an automatic agreement",
      async () => {
        assert.equal(
          (
            await owner.call(`/${rfp.id}/delivery`, {
              expectedVersion: rfp.version,
            })
          ).status,
          409,
        );
        rfp = ok(
          await owner.call(`/${rfp.id}/select`, {
            expectedVersion: rfp.version,
            proposalId: ap.id,
            proposalRevision: ap.revision,
          }),
        ).rfp;
        assert.equal(
          (
            await a.call(`/${rfp.id}/delivery`, {
              expectedVersion: rfp.version,
            })
          ).status,
          403,
        );
        const one = ok(
          await owner.call(`/${rfp.id}/delivery`, {
            expectedVersion: rfp.version,
          }),
          201,
        ).job;
        const two = ok(
          await owner.call(`/${rfp.id}/delivery`, {
            expectedVersion: rfp.version,
          }),
          201,
        ).job;
        assert.equal(one.id, two.id);
        const job = (await db.query("SELECT * FROM jobs WHERE id=$1", [one.id]))
          .rows[0];
        assert.equal(job.visibility, "invite_only");
        assert.equal(job.status, "draft");
        assert.equal(job.chosen_quote_id, null);
        assert.equal(job.source_rfp_id, rfp.id);
      const edited = await fetch(base.replace("/api/rfps", "/api/jobs") + "/" + job.id, { method:"PATCH", headers:{cookie:owner.cookie,"content-type":"application/json"}, body:JSON.stringify({title:job.title,description:job.description,trade:job.trade,location:job.location,status:"draft"}) });
      assert.equal(edited.status,200,await edited.text());
      assert.equal((await db.query("SELECT visibility FROM jobs WHERE id=$1",[job.id])).rows[0].visibility,"invite_only");
      assert.equal((await fetch(base.replace("/api/rfps","/api/jobs")+"/"+job.id,{headers:{cookie:b.cookie}})).status,404);

        assert.match(job.description, /revised installation approach/);
        assert.equal(ok(await a.call(`/${rfp.id}/workflow`)).deliveryJob, null);
        assert.equal(
          ok(await owner.call(`/${rfp.id}/workflow`)).deliveryJob.id,
          one.id,
        );
      },
    );
  } finally {
    await db.query(
      "DELETE FROM user_notifications WHERE source_kind='rfp' AND source_id=ANY($1::uuid[])",
      [ids.rfps],
    );
    await db.query("DELETE FROM jobs WHERE source_rfp_id=ANY($1::uuid[])", [
      ids.rfps,
    ]);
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
