import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
} from "node:crypto";
import nodemailer from "nodemailer";
import type { PoolClient } from "pg";
import { pool, HttpError, tx } from "./db.js";

function secret() {
  const value = process.env.AUTH_TOKEN_SECRET || "";
  if (value.length < 32)
    throw new HttpError(
      503,
      "Account email is not configured yet. Please try again later.",
    );
  return createHash("sha256").update(value).digest();
}
export const codeHash = (id: string, code: string) =>
  createHmac("sha256", secret()).update(`${id}:${code}`).digest("hex");
function seal(text: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", secret(), iv);
  const data = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64");
}
function open(value: string) {
  const data = Buffer.from(value, "base64");
  const cipher = createDecipheriv(
    "aes-256-gcm",
    secret(),
    data.subarray(0, 12),
  );
  cipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([
    cipher.update(data.subarray(28)),
    cipher.final(),
  ]).toString("utf8");
}
type Message = { text: string; html?: string; senderName?: string };
const escapeHtml = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
export function accountEmail(
  heading: string,
  description: string,
  url: string,
  label: string,
  note = "",
): Message {
  return {
    senderName: "Colabb",
    text: `${heading}\n\n${description}\n\n${label}: ${url}\n\n${note}\n\nColabb · A Sunhub company`,
    html: `<html><body style="margin:0;background:#f5f5f5;font-family:Arial,sans-serif;color:#192f3b"><table role="presentation" width="100%"><tr><td style="padding:40px 20px"><table role="presentation" style="max-width:520px;margin:auto;background:white;border:1px solid #dce2e6;border-radius:16px" width="100%"><tr><td style="padding:32px"><img src="${escapeHtml((process.env.APP_ORIGIN || "https://colabb.sunhub.com").replace(/\/$/, "") + "/brand/marks/lockup-ink.png")}" alt="Colabb" width="132" style="display:block;width:132px;height:auto;border:0"/><h1 style="font-size:25px;line-height:1.3;margin:28px 0 14px">${escapeHtml(heading)}</h1><p style="font-size:16px;line-height:1.6">${escapeHtml(description)}</p><p style="margin:28px 0"><a href="${escapeHtml(url)}" style="display:inline-block;padding:15px 22px;border-radius:8px;background:#ff6b00;color:#ffffff;font-weight:700;text-decoration:none">${escapeHtml(label)}</a></p><p style="font-size:13px;line-height:1.6;color:#526570">${escapeHtml(note)}</p><p style="font-size:12px;color:#526570;margin-top:30px">Colabb · A Sunhub company</p></td></tr></table></td></tr></table></body></html>`,
  };
}
export async function queueAccountMail(
  db: PoolClient,
  email: string,
  subject: string,
  message: Message,
  expiresAt: Date,
  inviteId: string | null = null,
) {
  const result = await db.query(
    "INSERT INTO email_outbox(recipient,subject,payload_encrypted,expires_at,team_invite_id) VALUES($1,$2,$3,$4,$5) RETURNING id",
    [
      email,
      subject.replace(/[\r\n]/g, " ").slice(0, 250),
      seal(JSON.stringify(message)),
      expiresAt,
      inviteId,
    ],
  );
  return result.rows[0].id as string;
}
export async function queueCode(
  db: PoolClient,
  email: string,
  code: string,
  purpose: "verify" | "reset",
) {
  const subject =
    purpose === "verify"
      ? "Verify your Colabb email"
      : "Reset your Colabb password";
  const text = `${purpose === "verify" ? "Welcome to Colabb. Your verification code is" : "Your Colabb password reset code is"}: ${code}\n\nEnter this code in Colabb. It expires in 10 minutes and can be used once. If you didn't request it, you can ignore this email.`;
  await queueAccountMail(
    db,
    email,
    subject,
    { text },
    new Date(Date.now() + 600000),
  );
}
let flushing = false;
export async function flushMail() {
  if (flushing || !process.env.SMTP_HOST) return;
  flushing = true;
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === "true",
    requireTLS: process.env.SMTP_REQUIRE_TLS !== "false",
    auth: process.env.SMTP_USER
      ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD }
      : undefined,
    connectionTimeout: 5000,
    socketTimeout: 10000,
  });
  try {
    // Short row locks prevent two API workers from delivering the same queued message.
    await tx(async (db) => {
      const { rows } = await db.query(
        "SELECT o.* FROM email_outbox o WHERE sent_at IS NULL AND payload_encrypted IS NOT NULL AND expires_at>now() AND available_at<=now() AND attempts<6 AND (team_invite_id IS NULL OR EXISTS(SELECT 1 FROM team_invites i JOIN companies c ON c.id=i.company_id WHERE i.id=o.team_invite_id AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at>now() AND c.profile_archived_at IS NULL)) AND (o.referral_id IS NULL OR EXISTS(SELECT 1 FROM company_referrals r JOIN companies c ON c.id=r.company_id WHERE r.id=o.referral_id AND r.accepted_at IS NULL AND r.revoked_at IS NULL AND r.declined_at IS NULL AND r.expires_at>now() AND c.profile_archived_at IS NULL AND NOT EXISTS(SELECT 1 FROM users existing_user WHERE existing_user.email=r.email))) AND (o.rfp_id IS NULL OR (EXISTS(SELECT 1 FROM memberships m JOIN users u ON u.id=m.user_id LEFT JOIN notification_preferences pref ON pref.user_id=u.id WHERE m.user_id=o.recipient_user_id AND m.company_id=o.recipient_company_id AND m.role IN ('owner','admin') AND u.email=o.recipient AND u.email_verified_at IS NOT NULL AND COALESCE(pref.rfp_email,true)) AND rfp_can_read(o.rfp_id,o.recipient_company_id) AND (o.event_key NOT LIKE 'rfp-deadline:%' OR EXISTS(SELECT 1 FROM rfps r WHERE r.id=o.rfp_id AND r.status='open' AND o.event_key='rfp-deadline:'||r.id::text||':'||(r.brief->>'deadline') AND r.brief->>'deadline'>=CURRENT_DATE::text AND NOT EXISTS(SELECT 1 FROM rfp_proposals p WHERE p.rfp_id=r.id AND p.company_id=o.recipient_company_id AND p.submitted IS NOT NULL))))) ORDER BY created_at LIMIT 5 FOR UPDATE OF o SKIP LOCKED",
      );
      for (const row of rows) {
        try {
          const payload = open(row.payload_encrypted);
          let message: Message = { text: payload };
          // Keep already queued verification/reset messages readable across releases.
          try {
            const parsed = JSON.parse(payload);
            if (typeof parsed.text === "string") message = parsed;
          } catch {}
          const configuredFrom =
            process.env.MAIL_FROM || "Colabb <hello@connect.local>";
          const senderAddress =
            /<([^<>]+)>/.exec(configuredFrom)?.[1] || configuredFrom;
          await transport.sendMail({
            from: message.senderName
              ? {
                  name: message.senderName
                    .replace(/[\r\n]/g, " ")
                    .slice(0, 180),
                  address: senderAddress,
                }
              : configuredFrom,
            to: row.recipient,
            subject: row.subject,
            text: message.text,
            html: message.html,
          });
          await db.query(
            "UPDATE email_outbox SET sent_at=now(),payload_encrypted=NULL WHERE id=$1",
            [row.id],
          );
        } catch {
          await db.query(
            "UPDATE email_outbox SET attempts=attempts+1,available_at=now()+interval '30 seconds'*power(2,attempts) WHERE id=$1",
            [row.id],
          );
        }
      }
    });
    await pool.query(
      "UPDATE email_outbox o SET payload_encrypted=NULL WHERE payload_encrypted IS NOT NULL AND (expires_at<=now() OR (referral_id IS NOT NULL AND EXISTS(SELECT 1 FROM company_referrals r WHERE r.id=o.referral_id AND (r.accepted_at IS NOT NULL OR r.revoked_at IS NOT NULL OR r.declined_at IS NOT NULL OR r.expires_at<=now() OR EXISTS(SELECT 1 FROM users existing_user WHERE existing_user.email=r.email)))) OR (team_invite_id IS NOT NULL AND EXISTS(SELECT 1 FROM team_invites i WHERE i.id=o.team_invite_id AND (i.revoked_at IS NOT NULL OR i.accepted_at IS NOT NULL OR i.expires_at<=now()))))",
    );
  } finally {
    transport.close();
    flushing = false;
  }
}
