import { pool } from "./db.js";

export type CompanyFollowCounts = { followers: number; following: number };

// Public company identities count once, even when multiple teammates follow.
// Personal followers count separately. Removed memberships and hidden companies
// must not inflate a company's public network.
export async function companyFollowCounts(
  id: string,
): Promise<CompanyFollowCounts | null> {
  const result = await pool.query<CompanyFollowCounts>(
    `
    SELECT (
      (SELECT count(DISTINCT f.company_id) FROM network_follows f
       JOIN memberships m ON m.user_id=f.user_id AND m.company_id=f.company_id
       JOIN companies source ON source.id=f.company_id
       WHERE f.followed_company_id=target.id AND source.profile_archived_at IS NULL
         AND source.is_demo=target.is_demo
         AND NOT EXISTS(SELECT 1 FROM blocks b WHERE
           (b.blocker_id=source.id AND b.blocked_id=target.id) OR
           (b.blocker_id=target.id AND b.blocked_id=source.id))) +
      (SELECT count(*) FROM individual_follows f WHERE f.company_id=target.id)
    )::int AS followers,
    (SELECT count(DISTINCT f.followed_company_id) FROM network_follows f
     JOIN memberships m ON m.user_id=f.user_id AND m.company_id=f.company_id
     JOIN companies destination ON destination.id=f.followed_company_id
     WHERE f.company_id=target.id AND destination.profile_archived_at IS NULL
       AND destination.is_demo=target.is_demo
       AND NOT EXISTS(SELECT 1 FROM blocks b WHERE
         (b.blocker_id=target.id AND b.blocked_id=destination.id) OR
         (b.blocker_id=destination.id AND b.blocked_id=target.id)))::int AS following
    FROM companies target WHERE target.id=$1 AND target.profile_archived_at IS NULL
  `,
    [id],
  );
  return result.rows[0] || null;
}
