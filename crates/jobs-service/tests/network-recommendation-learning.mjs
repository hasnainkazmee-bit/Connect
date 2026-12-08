// Real PostgreSQL evidence and authenticated recommendation handlers. Fixtures only.
import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";
const database = process.env.DATABASE_URL || "";
const base = process.env.JOBS_TEST_URL || "http://127.0.0.1:4421";
assert.ok(
  ["localhost", "127.0.0.1"].includes(new URL(database).hostname) &&
    new URL(database).pathname.includes("test"),
);
assert.ok(["localhost", "127.0.0.1"].includes(new URL(base).hostname));
const db = new pg.Client({ connectionString: database });
await db.connect();
const companyIds = [],
  userIds = [],
  jobIds = [],
  rfpIds = [],
  connectionIds = [];
const sql = await readFile(
  new URL("../src/network_business_signals.sql", import.meta.url),
  "utf8",
);
async function company(name, services = [], type = "Other", demo = false) {
  const id = (
    await db.query(
      "INSERT INTO companies(slug,name,type,services,listing_status,is_demo) VALUES($1,$2,$3,$4,'unclaimed',$5) RETURNING id",
      ["learn-" + randomUUID(), name, type, services, demo],
    )
  ).rows[0].id;
  companyIds.push(id);
  return id;
}
async function actor(cid, individual = false) {
  const user = (
    await db.query(
      "INSERT INTO users(email,name,password_hash,email_verified_at,onboarding_completed_at,account_type) VALUES($1,'Recommendation fixture','test',now(),now(),$2) RETURNING id",
      [randomUUID() + "@example.test", individual ? "individual" : "company"],
    )
  ).rows[0].id;
  userIds.push(user);
  if (cid)
    await db.query(
      "INSERT INTO memberships(user_id,company_id,role) VALUES($1,$2,'owner')",
      [user, cid],
    );
  const token = randomBytes(32).toString("hex");
  await db.query(
    "INSERT INTO sessions(token_hash,user_id,company_id,expires_at) VALUES($1,$2,$3,now()+interval '1 hour')",
    [createHash("sha256").update(token).digest("hex"), user, cid],
  );
  return { user, company: cid, cookie: "connect_session=" + token };
}
async function api(a, path, body, status = 200) {
  const r = await fetch(base + "/network-v2" + path, {
    method: body ? "POST" : "GET",
    headers: { cookie: a.cookie, "content-type": "application/json" },
    body: body && JSON.stringify(body),
  });
  const data = await r.json();
  assert.equal(r.status, status, JSON.stringify(data));
  return data;
}
const recs = (a) => api(a, "/companies?suggested=true&limit=50");
const signals = async (a) =>
  new Map(
    (await db.query(sql, [a.company, false, a.user])).rows.map((r) => [
      r.company_id,
      r.weight,
    ]),
  );
const near = (value, expected) =>
  assert.ok(
    Math.abs(value - expected) < 0.01,
    `${value} should be near ${expected}`,
  );
async function connection(a, partner) {
  const pair = [a.company, partner].sort();
  const id = (
    await db.query(
      "INSERT INTO connections(company_a,company_b) VALUES($1,$2) RETURNING id",
      pair,
    )
  ).rows[0].id;
  connectionIds.push(id);
  return id;
}
async function message(a, thread, sender, age = 0) {
  await db.query(
    "INSERT INTO messages(connection_id,sender_company_id,author_id,body,created_at) VALUES($1,$2,$3,'PRIVATE MESSAGE NOT FOR RECOMMENDATIONS',now()-make_interval(days=>$4))",
    [thread, sender, a.user, age],
  );
}
async function job(a) {
  const id = (
    await db.query(
      "INSERT INTO jobs(hiring_company_id,author_id,title,description,trade,location,status) VALUES($1,$2,'Closed project fixture','Historical work for recommendation testing.','other','Ohio','completed') RETURNING id",
      [a.company, a.user],
    )
  ).rows[0].id;
  jobIds.push(id);
  return id;
}
try {
  const a = await actor(await company("Our team", [], ""));
  const b = await actor(await company("Separate team", [], ""));
  const personal = await actor(null, true);
  const rotation = await actor(
    await company(
      "Installer team",
      ["Battery storage", "Solar installation"],
      "Installer",
    ),
  );
  const roof = await company("AAA Roofing match", ["Roofing"]);
  const engineer = await company("ZZZ Engineering match", ["Engineering"]);
  const partner = await company("Engineering partner", ["Engineering"]);
  const quotePartner = await company("Quote partner", ["Roofing"]);
  const rfpPartner = await company(
    "RFP partner",
    ["Battery storage"],
    "Manufacturer",
  );
  const jobPartner = await company(
    "Job conversation partner",
    ["Solar installation"],
    "Installer",
  );
  const demo = await company(
    "Other realm partner",
    ["Engineering"],
    "Other",
    true,
  );
  for (let i = 0; i < 6; i++) {
    await company(
      `Battery supplier ${i}`,
      ["Battery storage", "Equipment supply"],
      "Distributor",
    );
    await company(
      `Installer ${i}`,
      ["Solar installation", "Battery storage"],
      "Installer",
    );
    await company(`Engineer ${i}`, ["Engineering"], "Other");
  }
  const index = (r, id) => r.items.findIndex((c) => c.id === id);
  const before = await recs(a);
  assert.ok(
    index(before, roof) >= 0 && index(before, roof) < index(before, engineer),
  );
  const thread = await connection(a, partner);
  await message(a, thread, a.company);
  assert.equal(
    (await signals(a)).size,
    0,
    "One-sided outreach teaches nothing",
  );
  assert.deepEqual(
    (await recs(a)).items.map((c) => c.id),
    before.items.map((c) => c.id),
  );
  await message(a, thread, partner);
  near((await signals(a)).get(partner), 3);
  const learned = await recs(a);
  assert.ok(
    index(learned, engineer) < index(learned, roof),
    "Two-way conversations improve relevant capability ranking",
  );
  assert.equal(
    learned.items.find((c) => c.id === engineer).recommendation_reason,
    "Matches your business activity",
  );
  assert.ok(!JSON.stringify(learned).includes("PRIVATE MESSAGE"));
  assert.ok(
    learned.items.every(
      (c) => !("score" in c) && !("relevance" in c) && !("weight" in c),
    ),
  );
  assert.equal(
    (await signals(b)).size,
    0,
    "A different company cannot inherit this team's history",
  );
  assert.ok(index(await recs(b), roof) < index(await recs(b), engineer));
  assert.ok(
    index(await recs(personal), roof) < index(await recs(personal), engineer),
    "Individual account has no company business history",
  );

  await db.query(
    "UPDATE messages SET created_at=now()-interval '90 days' WHERE connection_id=$1 AND sender_company_id=$2",
    [thread, partner],
  );
  near((await signals(a)).get(partner), 1.5);
  for (let i = 0; i < 4; i++) await message(a, thread, a.company);
  near((await signals(a)).get(partner), 1.5); // More unanswered messages cannot refresh the reciprocal signal.
  await db.query(
    "UPDATE messages SET created_at=now()-interval '181 days' WHERE connection_id=$1 AND sender_company_id=$2",
    [thread, partner],
  );
  assert.equal((await signals(a)).has(partner), false);
  await message(a, thread, partner);
  await db.query("UPDATE connections SET status='disconnected' WHERE id=$1", [
    thread,
  ]);
  assert.equal((await signals(a)).has(partner), false);
  await db.query("UPDATE connections SET status='connected' WHERE id=$1", [
    thread,
  ]);
  await db.query("INSERT INTO blocks(blocker_id,blocked_id) VALUES($1,$2)", [
    partner,
    a.company,
  ]);
  assert.equal(
    (await signals(a)).has(partner),
    false,
    "Either direction of blocking removes learning",
  );
  await db.query("DELETE FROM blocks WHERE blocker_id=$1", [partner]);
  await db.query("UPDATE companies SET profile_archived_at=now() WHERE id=$1", [
    partner,
  ]);
  assert.equal((await signals(a)).has(partner), false);
  assert.ok(
    index(await recs(a), roof) < index(await recs(a), engineer),
    "Archive removes affinity despite the cached corpus",
  );
  await db.query("UPDATE companies SET profile_archived_at=NULL WHERE id=$1", [
    partner,
  ]);
  await api(a, "/recommendations/feedback", {
    id: randomUUID(),
    kind: "dismiss",
    company_ids: [partner],
  });
  assert.equal((await signals(a)).has(partner), false);
  const teammate = await actor(a.company);
  assert.equal(
    (await signals(teammate)).has(partner),
    true,
    "Dismissal remains personal to this company context",
  );
  const demoThread = await connection(a, demo);
  await message(a, demoThread, a.company);
  await message(a, demoThread, demo);
  assert.equal((await signals(a)).has(demo), false);

  const jid = await job(a);
  await db.query(
    "INSERT INTO job_invitations(job_id,provider_company_id,invited_by,created_at) VALUES($1,$2,$3,now()-interval '1 minute')",
    [jid, quotePartner, a.user],
  );
  assert.equal(
    (await signals(a)).has(quotePartner),
    false,
    "Unanswered invitations add no affinity",
  );
  const quote = (
    await db.query(
      "INSERT INTO job_quotes(job_id,provider_company_id,author_id,amount_cents) VALUES($1,$2,$3,100) RETURNING id",
      [jid, quotePartner, a.user],
    )
  ).rows[0].id;
  near((await signals(a)).get(quotePartner), 2);
  const bidder = await actor(quotePartner);
  near(
    (await signals(bidder)).get(a.company),
    2,
    "Learning works for the invited provider too",
  );
  await db.query("UPDATE job_quotes SET status='withdrawn' WHERE id=$1", [
    quote,
  ]);
  assert.equal((await signals(a)).has(quotePartner), false);
  await db.query("UPDATE job_quotes SET status='chosen' WHERE id=$1", [quote]);
  await db.query("UPDATE jobs SET chosen_quote_id=$2 WHERE id=$1", [
    jid,
    quote,
  ]);
  near((await signals(a)).get(quotePartner), 4);
  await db.query("UPDATE jobs SET status='cancelled' WHERE id=$1", [jid]);
  assert.equal((await signals(a)).has(quotePartner), false);
  await db.query("UPDATE jobs SET status='completed' WHERE id=$1", [jid]);

  const rid = (
    await db.query(
      "INSERT INTO rfps(company_id,created_by,updated_by,is_demo,status) VALUES($1,$2,$2,false,'closed') RETURNING id",
      [a.company, a.user],
    )
  ).rows[0].id;
  rfpIds.push(rid);
  await db.query(
    "INSERT INTO rfp_invitations(rfp_id,company_id,invited_by,created_at) VALUES($1,$2,$3,now()-interval '1 minute')",
    [rid, rfpPartner, a.user],
  );
  const proposal = (
    await db.query(
      "INSERT INTO rfp_proposals(rfp_id,company_id,author_id) VALUES($1,$2,$3) RETURNING id",
      [rid, rfpPartner, a.user],
    )
  ).rows[0].id;
  assert.equal(
    (await signals(a)).has(rfpPartner),
    false,
    "Draft proposals do not count as responses",
  );
  await db.query(
    "UPDATE rfp_proposals SET submitted='{}',submitted_at=now() WHERE id=$1",
    [proposal],
  );
  near((await signals(a)).get(rfpPartner), 2);
  await db.query(
    "UPDATE rfps SET status='selected',selected_proposal_id=$2,selected_company_id=$3 WHERE id=$1",
    [rid, proposal, rfpPartner],
  );
  near((await signals(a)).get(rfpPartner), 4);
  const proposer = await actor(rfpPartner);
  near((await signals(proposer)).get(a.company), 4);
  // Multiple outcomes with one company are bounded by the strongest outcome.
  const rfpThread = await connection(a, rfpPartner);
  await message(a, rfpThread, a.company);
  await message(a, rfpThread, rfpPartner);
  near((await signals(a)).get(rfpPartner), 4);

  for (const sender of [a.company, jobPartner]) {
    await db.query(
      "INSERT INTO job_messages(job_id,provider_company_id,sender_company_id,author_id,body) VALUES($1,$2,$3,$4,'PRIVATE JOB MESSAGE')",
      [jid, jobPartner, sender, a.user],
    );
    assert.equal((await signals(a)).has(jobPartner), sender === jobPartner);
  }
  near((await signals(a)).get(jobPartner), 3);
  const jobProvider = await actor(jobPartner);
  near((await signals(jobProvider)).get(a.company), 3);

  const initial = await recs(rotation);
  assert.equal(initial.heading.theme, "battery");
  assert.deepEqual(
    (await recs(rotation)).feed_items,
    initial.feed_items,
    "No exposure means no forced rotation",
  );
  const exposure = {
    id: randomUUID(),
    kind: "impression",
    company_ids: [],
    theme: initial.heading.theme,
  };
  await api(
    rotation,
    "/recommendations/feedback",
    { ...exposure, theme: "made-up-category" },
    400,
  );
  assert.equal(
    (await api(rotation, "/recommendations/feedback", exposure)).recorded,
    true,
  );
  await api(rotation, "/recommendations/feedback", exposure);
  assert.equal(
    (
      await db.query(
        "SELECT count(*)::int n FROM network_recommendation_events WHERE user_id=$1 AND theme='battery'",
        [rotation.user],
      )
    ).rows[0].n,
    1,
  );
  const after = await recs(rotation);
  assert.ok(
    ["installers", "engineers", "developers"].includes(after.heading.theme),
    `Actual exposure rotates to a different relevant business family, received ${after.heading.theme}`,
  );
  assert.equal(
    after.policy.eligible,
    false,
    "Rotation does not bypass the exposure cooldown",
  );
  assert.ok(after.feed_items.length >= 5 && after.feed_items.length <= 8);
  await db.query(
    "UPDATE network_recommendation_events SET created_at=now()-interval '8 days' WHERE user_id=$1",
    [rotation.user],
  );
  assert.equal(
    (await recs(rotation)).heading.theme,
    initial.heading.theme,
    "Old category history expires",
  );
  console.log(
    "Recommendation learning: real outcome weights, reciprocal conversations, decay, ranking, scope/privacy, exclusions and exposed-category rotation passed.",
  );
} finally {
  await db.query("BEGIN");
  try {
    await db.query("DELETE FROM messages WHERE connection_id=ANY($1::uuid[])", [
      connectionIds,
    ]);
    await db.query("DELETE FROM connections WHERE id=ANY($1::uuid[])", [
      connectionIds,
    ]);
    await db.query(
      "DELETE FROM blocks WHERE blocker_id=ANY($1::uuid[]) OR blocked_id=ANY($1::uuid[])",
      [companyIds],
    );
    await db.query("DELETE FROM jobs WHERE id=ANY($1::uuid[])", [jobIds]);
    await db.query("DELETE FROM rfps WHERE id=ANY($1::uuid[])", [rfpIds]);
    await db.query("DELETE FROM users WHERE id=ANY($1::uuid[])", [userIds]);
    await db.query("DELETE FROM companies WHERE id=ANY($1::uuid[])", [
      companyIds,
    ]);
    await db.query("COMMIT");
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  } finally {
    await db.end();
  }
}
