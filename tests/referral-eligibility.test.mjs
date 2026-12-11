import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { pool } from "../apps/api/dist/db.js";
import { reconcileReferrals } from "../apps/api/dist/referral-progress.js";
const database = new URL(process.env.DATABASE_URL);
assert.match(database.pathname, /_test$/);
assert.ok(["localhost", "127.0.0.1"].includes(database.hostname));

test("referral conversion handles claimed listings, shared teams and concurrent reconciliation", async () => {
  const users = [],
    companies = [],
    tag = randomUUID();
  async function person(label, domain) {
    const id = (
      await pool.query(
        "INSERT INTO users(name,email,password_hash,email_verified_at,onboarding_completed_at) VALUES($1,$2,'test-only',now(),now()) RETURNING id",
        [label, `${label.toLowerCase()}-${tag}@${domain}`],
      )
    ).rows[0].id;
    users.push(id);
    return id;
  }
  async function company(label, domain) {
    const id = (
      await pool.query(
        "INSERT INTO companies(name,slug,website,type,description,services,service_areas,location,created_at) VALUES($1,$2,$3,'Installer','A complete independent business installing solar projects throughout Ohio.',ARRAY['Solar installation'],ARRAY['Ohio'],'Cleveland, OH',now()-interval '30 days') RETURNING id",
        [
          label + " " + tag,
          label.toLowerCase() + "-" + tag,
          "https://" + domain,
        ],
      )
    ).rows[0].id;
    companies.push(id);
    return id;
  }
  async function referral(referrer, user) {
    const email = (
      await pool.query("SELECT email FROM users WHERE id=$1", [user])
    ).rows[0].email;
    return (
      await pool.query(
        "INSERT INTO company_referrals(company_id,email,first_name,token_hash,expires_at,created_at,accepted_at,accepted_user_id) VALUES($1,$2,'New', $3,now()+interval '30 days',now()-interval '1 hour',now()-interval '1 hour',$4) RETURNING id",
        [referrer, email, randomUUID(), user],
      )
    ).rows[0].id;
  }
  try {
    const owner = await person("Owner", "referrer.example.test");
    const parent = await company("Referrer", "referrer.example.test");
    await pool.query(
      "INSERT INTO memberships(user_id,company_id,role) VALUES($1,$2,'owner')",
      [owner, parent],
    );
    const claimant = await person("Claimant", "different.example.test");
    const claimed = await company("Claimed", "new-" + tag + ".example.test");
    await referral(parent, claimant);
    await pool.query(
      "INSERT INTO memberships(user_id,company_id,role) VALUES($1,$2,'owner')",
      [claimant, claimed],
    );
    await pool.query(
      "INSERT INTO company_claims(company_id,user_id,method,status) VALUES($1,$2,'manual','pending')",
      [claimed, claimant],
    );
    await reconcileReferrals(claimant);
    assert.equal(
      (
        await pool.query("SELECT referral_count FROM companies WHERE id=$1", [
          parent,
        ])
      ).rows[0].referral_count,
      0,
      "A pending claim is not proof",
    );
    await pool.query(
      "UPDATE company_claims SET status='approved' WHERE company_id=$1",
      [claimed],
    );
    await Promise.all([
      reconcileReferrals(claimant),
      reconcileReferrals(claimant),
      reconcileReferrals(claimant),
    ]);
    assert.equal(
      (
        await pool.query("SELECT referral_count FROM companies WHERE id=$1", [
          parent,
        ])
      ).rows[0].referral_count,
      1,
      "A newly claimed directory listing counts once",
    );
    const shared = await person("Shared", "shared-" + tag + ".example.test");
    const related = await company("Related", "shared-" + tag + ".example.test");
    await referral(parent, shared);
    await pool.query(
      "INSERT INTO memberships(user_id,company_id,role) VALUES($1,$2,'owner'),($3,$2,'member')",
      [shared, related, owner],
    );
    await reconcileReferrals(shared);
    assert.match(
      (
        await pool.query(
          "SELECT progress_reason FROM company_referrals WHERE accepted_user_id=$1",
          [shared],
        )
      ).rows[0].progress_reason,
      /separate team/,
    );
    assert.equal(
      (
        await pool.query("SELECT referral_count FROM companies WHERE id=$1", [
          parent,
        ])
      ).rows[0].referral_count,
      1,
    );
    const personal = await person("Personal", "gmail.com");
    const fake = await company("PersonalDomain", "gmail.com");
    await referral(parent, personal);
    await pool.query(
      "INSERT INTO memberships(user_id,company_id,role) VALUES($1,$2,'owner')",
      [personal, fake],
    );
    await reconcileReferrals(personal);
    assert.match(
      (
        await pool.query(
          "SELECT progress_reason FROM company_referrals WHERE accepted_user_id=$1",
          [personal],
        )
      ).rows[0].progress_reason,
      /work email/,
    );
    assert.equal(
      (
        await pool.query("SELECT referral_count FROM companies WHERE id=$1", [
          parent,
        ])
      ).rows[0].referral_count,
      1,
    );
  } finally {
    await pool.query("DELETE FROM companies WHERE id=ANY($1::uuid[])", [
      companies,
    ]);
    await pool.query("DELETE FROM users WHERE id=ANY($1::uuid[])", [users]);
    await pool.end();
  }
});
