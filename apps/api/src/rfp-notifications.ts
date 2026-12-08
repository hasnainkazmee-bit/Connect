import type { PoolClient } from "pg";
import { tx } from "./db.js";
import { accountEmail, queueAccountMail } from "./mail.js";
type DB = Pick<PoolClient, "query">;
export async function queueRfpMail(
  db: DB,
  target: string,
  r: any,
  text: string,
  key: string,
  excludeUser?: string,
) {
  if (r.is_demo) return;
  const recipients = (
    await db.query(
      `SELECT u.id,u.email FROM memberships m JOIN users u ON u.id=m.user_id LEFT JOIN notification_preferences p ON p.user_id=u.id WHERE m.company_id=$1 AND m.role IN('owner','admin') AND u.email_verified_at IS NOT NULL AND u.id IS DISTINCT FROM $2::uuid AND COALESCE(p.rfp_email,true) AND rfp_can_read($3,$1)`,
      [target, excludeUser || null, r.id],
    )
  ).rows;
  for (const user of recipients) {
    await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,73))", [
      `${user.id}:${key}`,
    ]);
    if (
      (
        await db.query(
          "SELECT 1 FROM email_outbox WHERE recipient_user_id=$1 AND event_key=$2 AND rfp_id=$3",
          [user.id, key, r.id],
        )
      ).rowCount
    )
      continue;
    const url =
      (process.env.APP_ORIGIN || "https://colabb.sunhub.com").replace(
        /\/$/,
        "",
      ) + `/network/rfps/${r.id}`;
    const id = await queueAccountMail(
      db as PoolClient,
      user.email,
      `Colabb · ${r.brief.title}`,
      accountEmail(
        r.brief.title,
        text,
        url,
        "Open RFP",
        "Manage RFP email notifications in your Colabb account settings.",
      ),
      new Date(Date.now() + 3 * 86400000),
    );
    await db.query(
      "UPDATE email_outbox SET rfp_id=$2,recipient_user_id=$3,recipient_company_id=$4,event_key=$5 WHERE id=$1",
      [id, r.id, user.id, target, key],
    );
  }
}
let running = false;
export async function queueRfpReminders() {
  if (running) return;
  running = true;
  try {
    await tx(async (db) => {
      const rows = (
        await db.query(
          `SELECT r.* FROM rfps r WHERE status='open' AND NOT is_demo AND brief->>'deadline'=(CURRENT_DATE+1)::text ORDER BY id FOR UPDATE SKIP LOCKED`,
        )
      ).rows;
      for (const r of rows) {
        const targets = (
          await db.query(
            `SELECT i.company_id FROM rfp_invitations i WHERE i.rfp_id=$1 AND NOT EXISTS(SELECT 1 FROM rfp_proposals p WHERE p.rfp_id=i.rfp_id AND p.company_id=i.company_id AND p.submitted IS NOT NULL) UNION SELECT company_id FROM rfp_proposals WHERE rfp_id=$1 AND submitted IS NULL`,
            [r.id],
          )
        ).rows;
        for (const target of targets)
          await queueRfpMail(
            db,
            target.company_id,
            r,
            `Proposals are due tomorrow (${r.brief.deadline}). Review the brief and any addenda before submitting.`,
            `rfp-deadline:${r.id}:${r.brief.deadline}`,
          );
      }
    });
  } finally {
    running = false;
  }
}
