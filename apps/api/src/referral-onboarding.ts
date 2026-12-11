import { randomBytes } from "node:crypto";
import type { PoolClient } from "pg";
import { z } from "zod";
import { HttpError } from "./db.js";
import { approveClaim, preventDuplicateCompany } from "./directory.js";
import { ensureUsername } from "./profiles.js";

export const referralCompanyChoice = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("create"),
    name: z.string().trim().min(2).max(120),
  }),
  z.object({ kind: z.literal("claim"), companyId: z.string().uuid() }),
  z.object({ kind: z.literal("join"), companyId: z.string().uuid() }),
]);

export async function selectReferralCompany(
  db: PoolClient,
  userId: string,
  choice: z.infer<typeof referralCompanyChoice>,
) {
  await db.query("SELECT id FROM users WHERE id=$1 FOR UPDATE", [userId]);
  const referral = (
    await db.query(
      "SELECT id,company_id,setup_kind,setup_company_id FROM company_referrals WHERE accepted_user_id=$1 AND revoked_at IS NULL AND declined_at IS NULL FOR UPDATE",
      [userId],
    )
  ).rows[0];
  if (!referral)
    throw new HttpError(
      409,
      "Join through your invitation before choosing a company.",
    );
  // Account creation and company selection are one transaction. Retries cannot
  // create another company or move an already accepted selection.
  if (referral.setup_company_id) {
    if (
      choice.kind !== "create" &&
      choice.companyId !== referral.setup_company_id
    )
      throw new HttpError(
        409,
        "Your company is already selected. Continue its setup.",
      );
    return;
  }
  let companyId: string;
  if (choice.kind === "create") {
    await preventDuplicateCompany(db, choice.name);
    companyId = (
      await db.query(
        "INSERT INTO companies(name,slug) VALUES($1,$2) RETURNING id",
        [
          choice.name,
          choice.name.toLowerCase().replace(/[^a-z0-9]+/g, "-") +
            "-" +
            randomBytes(4).toString("hex"),
        ],
      )
    ).rows[0].id;
    await ensureUsername(db, companyId, choice.name);
    await db.query(
      "INSERT INTO memberships(user_id,company_id,role) VALUES($1,$2,'owner')",
      [userId, companyId],
    );
  } else {
    const company = (
      await db.query(
        "SELECT id,listing_status FROM companies WHERE id=$1 AND profile_archived_at IS NULL AND NOT is_demo FOR UPDATE",
        [choice.companyId],
      )
    ).rows[0];
    if (!company)
      throw new HttpError(
        404,
        "This company is no longer available. Search again.",
      );
    if (company.id === referral.company_id)
      throw new HttpError(
        409,
        "This invitation is for your own company. To join the inviting company’s team, ask for a team invitation.",
      );
    if (choice.kind === "claim" && company.listing_status !== "unclaimed")
      throw new HttpError(
        409,
        "This company is already managed. Search again and request to join its team.",
      );
    if (choice.kind === "join" && company.listing_status === "unclaimed")
      throw new HttpError(
        409,
        "This company can be claimed. Search again to claim its profile.",
      );
    companyId = company.id;
  }
  await db.query(
    "UPDATE company_referrals SET setup_kind=$2,setup_company_id=$3 WHERE id=$1",
    [referral.id, choice.kind, companyId],
  );
}

// Read access is safe before email verification. Editing rights are only granted
// by the ordinary sourced-domain claim rules, or a separately reviewed claim.
export async function referralCompanySetup(
  db: Pick<PoolClient, "query">,
  userId: string,
) {
  const row = (
    await db.query(
      `SELECT r.company_id AS referring_company_id,r.setup_kind AS kind,
      c.id,c.name,c.username,c.slug,c.logo_url,c.logo_style,c.location,c.listing_status,
      m.role,u.email_verified_at,
      EXISTS(SELECT 1 FROM company_claim_domains d WHERE d.company_id=c.id AND d.domain=lower(split_part(u.email,'@',2))) AS email_matches,
      (SELECT status FROM company_claims WHERE company_id=c.id AND user_id=$1 ORDER BY created_at DESC LIMIT 1) AS claim_status,
      (SELECT status FROM team_join_requests WHERE company_id=c.id AND user_id=$1 ORDER BY created_at DESC LIMIT 1) AS join_status
    FROM company_referrals r JOIN users u ON u.id=r.accepted_user_id
    JOIN companies c ON c.id=r.setup_company_id AND c.profile_archived_at IS NULL
    LEFT JOIN memberships m ON m.company_id=c.id AND m.user_id=u.id
    WHERE r.accepted_user_id=$1 AND r.revoked_at IS NULL AND r.declined_at IS NULL`,
      [userId],
    )
  ).rows[0];
  if (!row) return null;
  const {
    referring_company_id,
    kind,
    role,
    email_verified_at,
    email_matches,
    claim_status,
    join_status,
    ...company
  } = row;
  const status = !email_verified_at
    ? "verify_email"
    : role
      ? "ready"
      : company.listing_status !== "unclaimed"
        ? join_status === "pending"
          ? "join_pending"
          : "join_required"
        : claim_status === "pending"
          ? "claim_pending"
          : email_matches
            ? "claim_ready"
            : "review_required";
  return { referring_company_id, kind, company, status, role };
}

export async function advanceReferralCompany(db: PoolClient, userId: string) {
  await db.query("SELECT id FROM users WHERE id=$1 FOR UPDATE", [userId]);
  let setup = await referralCompanySetup(db, userId);
  if (!setup) return null;
  if (setup.status === "claim_ready") {
    // Serialize with every other claim and recheck after taking the company lock.
    await db.query("SELECT id FROM companies WHERE id=$1 FOR UPDATE", [
      setup.company.id,
    ]);
    setup = (await referralCompanySetup(db, userId))!;
    if (setup.status === "claim_ready") {
      const claim = (
        await db.query(
          "INSERT INTO company_claims(company_id,user_id,method,role_description,evidence) VALUES($1,$2,'work_email','Company representative','Selected during referred company signup.') RETURNING id",
          [setup.company.id, userId],
        )
      ).rows[0];
      await approveClaim(
        db,
        claim.id,
        "verified_work_email",
        "Verified email matched an independently sourced company domain.",
      );
      setup = (await referralCompanySetup(db, userId))!;
    }
  }
  if (setup.status === "ready")
    await db.query(
      "UPDATE users SET onboarding_completed_at=COALESCE(onboarding_completed_at,now()) WHERE id=$1",
      [userId],
    );
  return setup;
}
