import type { PoolClient } from "pg";
import { randomBytes } from "node:crypto";
import { HttpError } from "./db.js";
import { hashToken } from "./auth.js";

export async function referralLink(
  db: Pick<PoolClient, "query">,
  code: string,
) {
  const row = (
    await db.query(
      `SELECT l.code,l.invited_by,c.id AS company_id,c.name AS company_name,
    COALESCE(c.username,c.slug) AS username,c.logo_url,u.name AS inviter_name
    FROM company_referral_links l JOIN companies c ON c.id=l.company_id JOIN users u ON u.id=l.invited_by
    JOIN memberships m ON m.user_id=l.invited_by AND m.company_id=l.company_id
    WHERE l.code=$1 AND c.listing_status='managed' AND c.profile_archived_at IS NULL AND NOT c.is_demo`,
      [code],
    )
  ).rows[0];
  if (!row)
    throw new HttpError(404, "This invitation link is no longer available.");
  return row;
}

// Shared links identify the inviter, not the recipient. Ordinary account email
// verification is still required; possession of this public URL proves nothing.
export async function attributeSharedReferral(
  db: PoolClient,
  code: string,
  userId: string,
  newAccount = false,
) {
  const user = (
    await db.query("SELECT id,name,email FROM users WHERE id=$1 FOR UPDATE", [
      userId,
    ])
  ).rows[0];
  const link = await referralLink(db, code);
  const accepted = (
    await db.query(
      "SELECT company_id FROM company_referrals WHERE accepted_user_id=$1",
      [userId],
    )
  ).rows[0];
  if (accepted) {
    if (accepted.company_id === link.company_id) return;
    throw new HttpError(
      409,
      "You already accepted another company’s invitation. Your original referral stays with that company.",
    );
  }
  if (!newAccount)
    throw new HttpError(
      409,
      "You already have a Colabb account. Referral invitations are for new members.",
    );
  if (
    (
      await db.query("SELECT 1 FROM memberships WHERE user_id=$1 LIMIT 1", [
        userId,
      ])
    ).rowCount
  )
    throw new HttpError(
      409,
      "You already belong to a Colabb company. Referrals are for separate companies joining for the first time.",
    );
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,60))", [
    user.email,
  ]);
  const existing = (
    await db.query(
      "SELECT * FROM company_referrals WHERE company_id=$1 AND email=$2 FOR UPDATE",
      [link.company_id, user.email],
    )
  ).rows[0];
  if (existing?.accepted_user_id)
    throw new HttpError(409, "This invitation has already been accepted.");
  if (existing) {
    // Joining explicitly through a public link is a new opt-in, even if an old
    // emailed invitation was declined. It does not re-enable invitation emails.
    await db.query(
      `UPDATE company_referrals SET accepted_user_id=$2,accepted_at=now(),revoked_at=NULL,
      created_at=now(),expires_at=now()+interval '90 days',declined_at=NULL,source='link',
      invited_by=$3,inviter_name=$4,progress_reason='Verify your email and complete company onboarding.' WHERE id=$1`,
      [existing.id, userId, link.invited_by, link.inviter_name],
    );
    await db.query(
      "UPDATE email_outbox SET payload_encrypted=NULL WHERE referral_id=$1 AND sent_at IS NULL",
      [existing.id],
    );
  } else {
    await db.query(
      `INSERT INTO company_referrals(company_id,invited_by,inviter_name,email,first_name,token_hash,expires_at,send_count,source,accepted_at,accepted_user_id,progress_reason)
      VALUES($1,$2,$3,$4,$5,$6,now()+interval '90 days',0,'link',now(),$7,'Verify your email and complete company onboarding.')`,
      [
        link.company_id,
        link.invited_by,
        link.inviter_name,
        user.email,
        user.name.split(/\s+/)[0].slice(0, 80),
        hashToken(randomBytes(32).toString("hex")),
        userId,
      ],
    );
  }
  await db.query("UPDATE users SET account_type='company' WHERE id=$1", [
    userId,
  ]);
}
