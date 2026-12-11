import { personalDomains } from "./shared/personal-email-domains.js";
import type { PoolClient } from "pg";
import { tx } from "./db.js";
import { accountEmail, queueAccountMail } from "./mail.js";

export function businessDomain(website: string): string | null {
  try {
    const url = new URL(
      /^https?:\/\//i.test(website) ? website : "https://" + website,
    );
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    if (
      !/^https?:$/.test(url.protocol) ||
      !host.includes(".") ||
      /^\d[\d.]+$/.test(host)
    )
      return null;
    return host;
  } catch {
    return null;
  }
}

// One serialized conversion pass makes company/domain uniqueness and milestone
// mail atomic across workers. Award dates never reset when the dashboard loads.
export async function reconcileReferrals(userId?: string) {
  return tx(async (db) => {
    await db.query(
      "SELECT pg_advisory_xact_lock(hashtextextended('colabb-company-referrals',60))",
    );
    const referrals = (
      await db.query(
        `SELECT r.*,u.email_verified_at,u.onboarding_completed_at,u.email AS user_email
       FROM company_referrals r JOIN users u ON u.id=r.accepted_user_id
       WHERE r.accepted_at IS NOT NULL AND r.qualified_at IS NULL AND r.revoked_at IS NULL AND r.declined_at IS NULL
         AND ($1::uuid IS NULL OR r.accepted_user_id=$1)
         AND r.accepted_at>now()-interval '90 days'
       ORDER BY r.checked_at NULLS FIRST,r.created_at LIMIT 100 FOR UPDATE OF r`,
        [userId || null],
      )
    ).rows;
    for (const r of referrals) {
      let reason = "Finish setting up your company.";
      const companies = (
        await db.query(
          `SELECT c.*,m.role,EXISTS(SELECT 1 FROM company_claims cl WHERE cl.company_id=c.id AND cl.status='approved') AS approved_claim
         FROM memberships m JOIN companies c ON c.id=m.company_id
         WHERE m.user_id=$1 AND m.role IN ('owner','admin') AND c.first_member_at>=$2
           AND c.listing_status='managed' AND c.profile_archived_at IS NULL AND NOT c.is_demo
         ORDER BY c.first_member_at,c.id`,
          [r.accepted_user_id, r.created_at],
        )
      ).rows;
      if (!r.email_verified_at) reason = "Verify your email address.";
      else if (!r.onboarding_completed_at)
        reason = "Complete company onboarding.";
      else if (!companies.length)
        reason =
          "Create a new company or claim a public listing. Existing Colabb teams do not count.";
      else
        for (const c of companies) {
          if (
            c.id === r.company_id ||
            (
              await db.query(
                `SELECT 1 FROM memberships a JOIN memberships b ON a.user_id=b.user_id
           WHERE a.company_id=$1 AND b.company_id=$2 LIMIT 1`,
                [c.id, r.company_id],
              )
            ).rowCount
          ) {
            reason =
              "The referred company must have a separate team from the inviting company.";
            continue;
          }
          const domain = businessDomain(c.website);
          const referrer = (
            await db.query(
              "SELECT website FROM companies WHERE id=$1 AND profile_archived_at IS NULL",
              [r.company_id],
            )
          ).rows[0];
          if (!referrer) {
            reason = "The inviting company is no longer active.";
            continue;
          }
          if (!domain) {
            reason = "Add your company website.";
            continue;
          }
          if (businessDomain(referrer.website) === domain) {
            reason = "The referred company must be a separate business.";
            continue;
          }
          if (
            !c.type.trim() ||
            !c.location.trim() ||
            !c.services.length ||
            !c.service_areas.length ||
            (c.description.trim().length < 40 && c.tagline.trim().length < 20)
          ) {
            reason =
              "Add your company type, overview, location, services and service area.";
            continue;
          }
          const emailDomain = r.user_email.split("@")[1];
          if (!(
            (!personalDomains.has(emailDomain) &&
              (emailDomain === domain ||
                domain.endsWith("." + emailDomain) ||
                emailDomain.endsWith("." + domain))) ||
            c.approved_claim
          )) {
            reason =
              "Use a verified work email matching the company website, or complete an approved company claim.";
            continue;
          }
          const duplicate = (
            await db.query(
              `SELECT 1 FROM company_referrals WHERE id<>$1 AND (joined_company_id=$2 OR qualified_domain=$3)
           UNION ALL SELECT 1 FROM companies WHERE id<>$2 AND first_member_at<$4 AND
            lower(regexp_replace(split_part(regexp_replace(website,'^https?://','','i'),'/',1),'^www\\.','','i'))=$3 LIMIT 1`,
              [r.id, c.id, domain, r.created_at],
            )
          ).rowCount;
          if (duplicate) {
            reason =
              "This business has already joined or been credited to a referral.";
            continue;
          }
          await db.query(
            "UPDATE company_referrals SET joined_company_id=$2,qualified_domain=$3,qualified_at=now(),progress_reason='',checked_at=now() WHERE id=$1",
            [r.id, c.id, domain],
          );
          await awardMilestones(db, r.company_id);
          reason = "";
          break;
        }
      if (reason)
        await db.query(
          "UPDATE company_referrals SET progress_reason=$2,checked_at=now() WHERE id=$1",
          [r.id, reason],
        );
    }
  });
}

async function awardMilestones(db: PoolClient, companyId: string) {
  const count = Number(
    (
      await db.query(
        "SELECT count(*) FROM company_referrals WHERE company_id=$1 AND qualified_at IS NOT NULL",
        [companyId],
      )
    ).rows[0].count,
  );
  const company = (
    await db.query("SELECT name FROM companies WHERE id=$1 FOR UPDATE", [
      companyId,
    ])
  ).rows[0];
  for (const milestone of [
    { tier: "verified", count: 3, days: 30, label: "Community verified" },
    { tier: "platinum", count: 10, days: 90, label: "Platinum Company" },
  ]) {
    if (count < milestone.count) continue;
    const earned = await db.query(
      "INSERT INTO company_referral_awards(company_id,tier,visibility_until) VALUES($1,$2,now()+$3*interval '1 day') ON CONFLICT DO NOTHING RETURNING tier",
      [companyId, milestone.tier, milestone.days],
    );
    if (!earned.rowCount) continue;
    const recipients = (
      await db.query(
        "SELECT u.email FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.company_id=$1 AND m.role IN ('owner','admin') AND u.email_verified_at IS NOT NULL",
        [companyId],
      )
    ).rows;
    for (const u of recipients)
      await queueAccountMail(
        db,
        u.email,
        `${company.name} earned ${milestone.label}`,
        accountEmail(
          `${company.name} is now ${milestone.label}.`,
          `Your team has brought ${count} companies to Colabb. Your badge is now on your company profile, cards and posts. Your company also receives ${milestone.days} days of ${milestone.tier === "platinum" ? "priority" : "extra"} visibility in relevant company recommendations.${milestone.tier === "platinum" ? " You also unlock 90 days of directory priority among equally complete profiles and a lasting report of recommendation views and new followers." : ""} This recognition celebrates completed company referrals; it does not verify trade licenses or certifications.`,
          (process.env.APP_ORIGIN || "https://colabb.sunhub.com").replace(
            /\/$/,
            "",
          ) + "/invite-to-colabb",
          "See your rewards",
        ),
        new Date(Date.now() + 7 * 86400000),
      );
  }
  await db.query(
    `UPDATE companies SET referral_count=$2,referral_tier=CASE WHEN $2>=10 THEN 'platinum' WHEN $2>=3 THEN 'verified' ELSE 'none' END,
    referral_visibility_until=(SELECT max(visibility_until) FROM company_referral_awards WHERE company_id=$1) WHERE id=$1`,
    [companyId, count],
  );
}
