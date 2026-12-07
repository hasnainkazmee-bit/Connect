import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { randomBytes } from "node:crypto";
import type { PoolClient } from "pg";
import { pool, tx, HttpError } from "./db.js";
import {
  requireVerified,
  requireAdmin,
  hashToken,
  hashPassword,
  createSession,
} from "./auth.js";
import { sessionPayload } from "./accounts.js";
import { ensureUsername } from "./profiles.js";
import { accountEmail, queueAccountMail, flushMail } from "./mail.js";

const tokenInput = z.string().regex(/^[a-f0-9]{64}$/);
const idInput = z.string().uuid();
const origin = () =>
  (process.env.APP_ORIGIN || "http://localhost:5173").replace(/\/$/, "");
const flush = () => {
  void flushMail().catch(() => {});
};
const personalDomains = new Set([
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "yahoo.co.uk",
  "ymail.com",
  "hotmail.com",
  "hotmail.co.uk",
  "outlook.com",
  "live.com",
  "msn.com",
  "icloud.com",
  "me.com",
  "mac.com",
  "aol.com",
  "proton.me",
  "protonmail.com",
  "pm.me",
  "mail.com",
  "gmx.com",
  "gmx.de",
  "yandex.com",
  "qq.com",
  "163.com",
  "126.com",
  "zoho.com",
  "fastmail.com",
  "hey.com",
]);
const fields =
  "c.id,c.name,c.username,c.slug,c.logo_url,c.logo_style,c.location,c.type,c.listing_status";
const activeInvite =
  "i.expires_at>now() AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND c.profile_archived_at IS NULL";
// Website matches are discovery hints, not authorization. Claim domains retain
// their independently sourced meaning. Personal mail domains never suggest teams.
const domainMatch = `(EXISTS(SELECT 1 FROM company_claim_domains d WHERE d.company_id=c.id AND d.domain=$2)
 OR lower(regexp_replace(split_part(regexp_replace(c.website,'^https?://','','i'),'/',1),'^www\\.','','i'))=$2
 OR lower(split_part(regexp_replace(c.website,'^https?://','','i'),'/',1)) LIKE '%.'||$2)`;

async function lockCompany(db: PoolClient, companyId: string) {
  const company = (
    await db.query(
      "SELECT id,name,username,slug FROM companies WHERE id=$1 AND listing_status='managed' AND profile_archived_at IS NULL AND NOT is_demo FOR UPDATE",
      [companyId],
    )
  ).rows[0];
  if (!company)
    throw new HttpError(404, "This company is not accepting team requests.");
  return company;
}
async function checkAdministrator(
  db: PoolClient,
  companyId: string,
  userId: string,
) {
  const member = (
    await db.query(
      "SELECT role FROM memberships WHERE company_id=$1 AND user_id=$2",
      [companyId, userId],
    )
  ).rows[0];
  if (!member || !["owner", "admin"].includes(member.role))
    throw new HttpError(
      403,
      "Only company owners and administrators can manage team access.",
    );
  return member.role;
}
async function useInvitation(
  db: PoolClient,
  invite: any,
  userId: string,
  sessionHash?: string,
) {
  await db.query(
    "UPDATE users SET account_type='company',onboarding_completed_at=COALESCE(onboarding_completed_at,now()) WHERE id=$1",
    [userId],
  );
  await db.query(
    "INSERT INTO memberships(user_id,company_id,role,title) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING",
    [userId, invite.company_id, invite.role, invite.job_title],
  );
  await db.query("UPDATE team_invites SET accepted_at=now() WHERE id=$1", [
    invite.id,
  ]);
  await db.query(
    "UPDATE team_join_requests SET status='approved',reviewed_by=$3,reviewed_at=now(),updated_at=now() WHERE company_id=$1 AND user_id=$2 AND status='pending'",
    [invite.company_id, userId, invite.invited_by],
  );
  if (sessionHash)
    await db.query("UPDATE sessions SET company_id=$1 WHERE token_hash=$2", [
      invite.company_id,
      sessionHash,
    ]);
}
async function invitationForToken(db: PoolClient, token: string) {
  const target = (
    await db.query("SELECT company_id FROM team_invites WHERE token_hash=$1", [
      hashToken(token),
    ])
  ).rows[0];
  if (!target)
    throw new HttpError(
      404,
      "This invitation has expired or was already used. Ask your team for a new invitation.",
    );
  await lockCompany(db, target.company_id);
  const invite = (
    await db.query(
      "SELECT * FROM team_invites WHERE token_hash=$1 AND expires_at>now() AND accepted_at IS NULL AND revoked_at IS NULL FOR UPDATE",
      [hashToken(token)],
    )
  ).rows[0];
  if (!invite)
    throw new HttpError(
      404,
      "This invitation has expired or was already used. Ask your team for a new invitation.",
    );
  return invite;
}

export function teamOnboardingRoutes() {
  const router = Router();
  const registerLimit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error: "Too many attempts. Please wait before trying again." },
  });
  router.get("/team/invites/preview/:token", async (req, res) => {
    const token = tokenInput.parse(req.params.token);
    const invite = (
      await pool.query(
        `SELECT c.id,c.name,c.username,c.slug,c.logo_url,c.logo_style,i.role,i.job_title,i.email,COALESCE(u.name,'A company administrator') AS invited_by_name,EXISTS(SELECT 1 FROM users recipient WHERE recipient.email=i.email) AS account_exists FROM team_invites i JOIN companies c ON c.id=i.company_id LEFT JOIN users u ON u.id=i.invited_by WHERE i.token_hash=$1 AND ${activeInvite}`,
        [hashToken(token)],
      )
    ).rows[0];
    if (!invite)
      throw new HttpError(
        404,
        "This invitation has expired or was already used. Ask your team for a new invitation.",
      );
    // This is a private email capability, not the public company welcome URL.
    res.set("Referrer-Policy", "no-referrer");
    res.json({
      ...invite,
      emailHint: invite.email.slice(0, 1) + "•••@" + invite.email.split("@")[1],
      emailMatches: req.auth ? req.auth.email === invite.email : null,
    });
  });
  router.post(
    "/team/invites/:token/register",
    registerLimit,
    async (req, res) => {
      const token = tokenInput.parse(req.params.token);
      const input = z
        .object({
          password: z.string().min(12, "Use at least 12 characters.").max(128),
        })
        .parse(req.body);
      if (req.auth)
        throw new HttpError(
          409,
          "You’re already signed in. Accept this invitation with the invited account.",
        );
      const hashed = await hashPassword(input.password);
      const result = await tx(async (db) => {
        const invite = await invitationForToken(db, token);
        // A one-time emailed invitation proves the address for a new account. It
        // must never set or replace the credentials of an existing account.
        await db.query(
          "SELECT pg_advisory_xact_lock(hashtextextended($1,51))",
          [invite.email],
        );
        if (
          (await db.query("SELECT 1 FROM users WHERE email=$1", [invite.email]))
            .rowCount
        )
          throw new HttpError(
            409,
            "You already have an account. Sign in to join this team.",
          );
        const name =
          invite.email
            .split("@")[0]
            .replace(/[._-]+/g, " ")
            .slice(0, 100) || "Team member";
        const user = (
          await db.query(
            "INSERT INTO users(name,email,password_hash,account_type,email_verified_at,onboarding_completed_at) VALUES($1,$2,$3,'company',now(),now()) RETURNING id",
            [name, invite.email, hashed],
          )
        ).rows[0];
        await useInvitation(db, invite, user.id);
        await db.query(
          "INSERT INTO auth_events(user_id,event) VALUES($1,'registered_with_team_invitation')",
          [user.id],
        );
        return { userId: user.id, companyId: invite.company_id };
      });
      await createSession(
        res,
        result.userId,
        result.companyId,
        req.get("user-agent"),
      );
      res
        .status(201)
        .json(await sessionPayload(result.userId, result.companyId));
    },
  );
  router.post(
    "/team/invites/:token/accept",
    requireVerified,
    async (req, res) => {
      const token = tokenInput.parse(req.params.token);
      const companyId = await tx(async (db) => {
        const invite = await invitationForToken(db, token);
        if (invite.email !== req.auth!.email)
          throw new HttpError(
            403,
            "Sign in with the email address this invitation was sent to.",
          );
        await useInvitation(db, invite, req.auth!.userId, req.auth!.tokenHash);
        return invite.company_id;
      });
      res.json(await sessionPayload(req.auth!.userId, companyId));
    },
  );
  router.post("/team/invites", requireAdmin, async (req, res) => {
    const { email, role, jobTitle } = z
      .object({
        email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
        role: z.enum(["admin", "member"]).default("member"),
        jobTitle: z.string().trim().max(120).default(""),
      })
      .parse(req.body);
    if (process.env.NODE_ENV === "production" && !process.env.SMTP_HOST)
      throw new HttpError(
        503,
        "Invitation email is temporarily unavailable. Please try again later.",
      );
    const token = randomBytes(32).toString("hex");
    const result = await tx(async (db) => {
      const company = await lockCompany(db, req.auth!.companyId!);
      const actorRole = await checkAdministrator(
        db,
        company.id,
        req.auth!.userId,
      );
      if (role === "admin" && actorRole !== "owner")
        throw new HttpError(403, "Only the owner can invite an administrator.");
      if (
        (
          await db.query(
            "SELECT 1 FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.company_id=$1 AND u.email=$2",
            [company.id, email],
          )
        ).rowCount
      )
        throw new HttpError(
          409,
          "This person already has access to your company.",
        );
      const recent = (
        await db.query(
          "SELECT count(*)::int AS count FROM team_invites WHERE company_id=$1 AND created_at>now()-interval '1 hour'",
          [company.id],
        )
      ).rows[0].count;
      if (recent >= 50)
        throw new HttpError(
          429,
          "You’ve sent several invitations. Please wait before sending more.",
        );
      await db.query(
        "UPDATE team_invites SET revoked_at=now() WHERE company_id=$1 AND email=$2 AND accepted_at IS NULL AND revoked_at IS NULL",
        [company.id, email],
      );
      const invite = (
        await db.query(
          "INSERT INTO team_invites(token_hash,company_id,email,role,job_title,invited_by,expires_at) VALUES($1,$2,$3,$4,$5,$6,now()+interval '3 days') RETURNING id,expires_at",
          [
            hashToken(token),
            company.id,
            email,
            role,
            jobTitle,
            req.auth!.userId,
          ],
        )
      ).rows[0];
      company.username = await ensureUsername(db, company.id, company.name);
      const url = `${origin()}/invite/${token}`;
      await queueAccountMail(
        db,
        email,
        `${req.auth!.name} invited you to ${company.name} on Colabb`,
        accountEmail(
          `${req.auth!.name} invited you to join ${company.name}.`,
          "Create your password to join the team. If you already have a Colabb account, sign in with this email.",
          url,
          "Join " + company.name,
          "This invitation is for " +
            email +
            " and expires in 3 days. If you weren’t expecting it, you can ignore this email.",
        ),
        new Date(invite.expires_at),
        invite.id,
      );
      await db.query(
        "SELECT connect_notify(NULL,u.id,$1,$2,$3,'team_invite','team',$4,$5,$6,'invite',$7) FROM users u WHERE u.email=$8 AND u.email_verified_at IS NOT NULL",
        [
          company.id,
          req.auth!.userId,
          `invite:${invite.id}`,
          company.name,
          `${req.auth!.name} invited you to join the team.`,
          `/join/${company.username}`,
          invite.id,
          email,
        ],
      );
      // Existing in-app notifications use the safe company welcome link.
      return {
        id: invite.id,
        invitationUrl: url,
        url: `${origin()}/join/${company.username}`,
        expiresIn: "3 days",
        delivery: "queued",
      };
    });
    flush();
    res.status(201).json(result);
  });
  router.get("/team/invites", requireAdmin, async (req, res) => {
    res.json(
      (
        await pool.query(
          `SELECT i.id,i.email,i.role,i.job_title,i.expires_at,i.created_at,
      CASE WHEN o.sent_at IS NOT NULL THEN 'sent' WHEN o.attempts>=6 THEN 'failed' WHEN o.id IS NOT NULL THEN 'queued' ELSE 'link_only' END AS delivery
      FROM team_invites i LEFT JOIN LATERAL (SELECT id,sent_at,attempts FROM email_outbox WHERE team_invite_id=i.id ORDER BY created_at DESC LIMIT 1) o ON true
      WHERE i.company_id=$1 AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at>now() ORDER BY i.created_at DESC`,
          [req.auth!.companyId],
        )
      ).rows,
    );
  });
  router.delete("/team/invites/:id", requireAdmin, async (req, res) => {
    await tx(async (db) => {
      await lockCompany(db, req.auth!.companyId!);
      const role = await checkAdministrator(
        db,
        req.auth!.companyId!,
        req.auth!.userId,
      );
      const invite = (
        await db.query(
          "SELECT id,role FROM team_invites WHERE id=$1 AND company_id=$2 AND accepted_at IS NULL AND revoked_at IS NULL FOR UPDATE",
          [idInput.parse(req.params.id), req.auth!.companyId],
        )
      ).rows[0];
      if (!invite) throw new HttpError(404, "Invitation no longer active.");
      if (invite.role === "admin" && role !== "owner")
        throw new HttpError(
          403,
          "Only the owner can revoke an administrator invitation.",
        );
      await db.query("UPDATE team_invites SET revoked_at=now() WHERE id=$1", [
        invite.id,
      ]);
      await db.query(
        "UPDATE email_outbox SET payload_encrypted=NULL WHERE team_invite_id=$1 AND sent_at IS NULL",
        [invite.id],
      );
    });
    res.json({ ok: true });
  });

  router.get("/onboarding/teams", requireVerified, async (req, res) => {
    const query = z
      .string()
      .trim()
      .max(120)
      .parse(req.query.q || "");
    const selected = req.query.company
      ? idInput.parse(req.query.company)
      : null;
    const rawDomain = req.auth!.email.split("@")[1];
    const domain = personalDomains.has(rawDomain) ? "" : rawDomain;
    const companies = (
      await pool.query(
        `SELECT ${fields},${domainMatch} AND $2<>'' AS domain_match,
      EXISTS(SELECT 1 FROM memberships m WHERE m.company_id=c.id AND m.user_id=$1) AS member,
      EXISTS(SELECT 1 FROM team_invites i WHERE i.company_id=c.id AND i.email=$4 AND ${activeInvite}) AS invited,
      EXISTS(SELECT 1 FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.company_id=c.id AND m.role IN('owner','admin') AND u.email_verified_at IS NOT NULL) AS can_request,
      (SELECT status FROM team_join_requests r WHERE r.company_id=c.id AND r.user_id=$1 ORDER BY created_at DESC LIMIT 1) AS request_status
      FROM companies c WHERE c.profile_archived_at IS NULL AND NOT c.is_demo AND
      (($5::uuid IS NOT NULL AND c.id=$5) OR ($3<>'' AND c.name ILIKE '%'||$3||'%') OR ($3='' AND (($2<>'' AND ${domainMatch}) OR EXISTS(SELECT 1 FROM team_invites i WHERE i.company_id=c.id AND i.email=$4 AND ${activeInvite}) OR EXISTS(SELECT 1 FROM memberships m WHERE m.company_id=c.id AND m.user_id=$1) OR EXISTS(SELECT 1 FROM team_join_requests r WHERE r.company_id=c.id AND r.user_id=$1 AND r.status IN('pending','approved','declined')))))
      ORDER BY invited DESC,member DESC,domain_match DESC,c.name LIMIT 20`,
        [req.auth!.userId, domain, query, req.auth!.email, selected],
      )
    ).rows;
    const requests = (
      await pool.query(
        `SELECT r.id AS request_id,r.status,r.message,r.created_at,${fields} FROM team_join_requests r JOIN companies c ON c.id=r.company_id WHERE r.user_id=$1 AND c.profile_archived_at IS NULL ORDER BY r.created_at DESC LIMIT 20`,
        [req.auth!.userId],
      )
    ).rows;
    res.json({
      companies,
      requests,
      email: req.auth!.email,
      domain: domain || null,
    });
  });
  router.post(
    "/companies/:id/join-requests",
    requireVerified,
    async (req, res) => {
      const companyId = idInput.parse(req.params.id);
      const { message } = z
        .object({ message: z.string().trim().max(500).default("") })
        .parse(req.body);
      const request = await tx(async (db) => {
        const company = await lockCompany(db, companyId);
        if (
          (
            await db.query(
              "SELECT 1 FROM memberships WHERE company_id=$1 AND user_id=$2",
              [companyId, req.auth!.userId],
            )
          ).rowCount
        )
          throw new HttpError(
            409,
            "You’re already on this team. Switch to this company from your account menu.",
          );
        const pending = (
          await db.query(
            "SELECT id,status FROM team_join_requests WHERE company_id=$1 AND user_id=$2 AND status='pending'",
            [companyId, req.auth!.userId],
          )
        ).rows[0];
        if (pending) return pending;
        await db.query(
          "SELECT pg_advisory_xact_lock(hashtextextended($1,52))",
          [req.auth!.userId],
        );
        const recent = (
          await db.query(
            "SELECT count(*)::int AS count FROM team_join_requests WHERE user_id=$1 AND created_at>now()-interval '1 day'",
            [req.auth!.userId],
          )
        ).rows[0].count;
        if (recent >= 5)
          throw new HttpError(
            429,
            "You can send up to five team requests per day.",
          );
        if (
          (
            await db.query(
              "SELECT 1 FROM team_join_requests WHERE company_id=$1 AND user_id=$2 AND status='declined' AND reviewed_at>now()-interval '1 day'",
              [companyId, req.auth!.userId],
            )
          ).rowCount
        )
          throw new HttpError(
            429,
            "This team declined your recent request. You can request again tomorrow.",
          );
        const admins = (
          await db.query(
            "SELECT u.id,u.email FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.company_id=$1 AND m.role IN('owner','admin') AND u.email_verified_at IS NOT NULL",
            [companyId],
          )
        ).rows;
        if (!admins.length)
          throw new HttpError(
            409,
            "This company has no available administrator. Contact Colabb support for help joining.",
          );
        const row = (
          await db.query(
            "INSERT INTO team_join_requests(company_id,user_id,message) VALUES($1,$2,$3) RETURNING id,status",
            [companyId, req.auth!.userId, message],
          )
        ).rows[0];
        await db.query(
          "UPDATE users SET onboarding_completed_at=COALESCE(onboarding_completed_at,now()) WHERE id=$1",
          [req.auth!.userId],
        );
        const link = `/settings/team?company=${companyId}`;
        await db.query(
          "SELECT connect_notify($1,NULL,NULL,$2,$3,'team_join_request','team',$4,$5,$6,'team_join_request',$7)",
          [
            companyId,
            req.auth!.userId,
            `team-request:${row.id}`,
            `${req.auth!.name} wants to join your team`,
            `${req.auth!.email} requested access to ${company.name}.`,
            link,
            row.id,
          ],
        );
        for (const admin of admins)
          await queueAccountMail(
            db,
            admin.email,
            `${req.auth!.name} requested to join ${company.name}`,
            accountEmail(
              `${req.auth!.name} wants to join ${company.name}.`,
              `${req.auth!.email} requested team access.${message ? " Message: " + message : ""}`,
              origin() + link,
              "Review request",
              "Approve only people who should have access to your company’s shared workspace.",
            ),
            new Date(Date.now() + 7 * 86400000),
          );
        return row;
      });
      flush();
      res.status(201).json(request);
    },
  );
  router.delete(
    "/team/join-requests/:id",
    requireVerified,
    async (req, res) => {
      const result = await pool.query(
        "UPDATE team_join_requests SET status='cancelled',updated_at=now() WHERE id=$1 AND user_id=$2 AND status='pending' RETURNING id",
        [idInput.parse(req.params.id), req.auth!.userId],
      );
      if (!result.rowCount)
        throw new HttpError(404, "This request is no longer pending.");
      res.json({ ok: true });
    },
  );
  router.get("/team/join-requests", requireAdmin, async (req, res) => {
    res.json(
      (
        await pool.query(
          "SELECT r.id,r.message,r.created_at,u.name,u.email FROM team_join_requests r JOIN users u ON u.id=r.user_id WHERE r.company_id=$1 AND r.status='pending' ORDER BY r.created_at",
          [req.auth!.companyId],
        )
      ).rows,
    );
  });
  router.post(
    "/team/join-requests/:id/review",
    requireAdmin,
    async (req, res) => {
      const id = idInput.parse(req.params.id);
      const { decision } = z
        .object({ decision: z.enum(["approve", "decline"]) })
        .parse(req.body);
      const result = await tx(async (db) => {
        const company = await lockCompany(db, req.auth!.companyId!);
        await checkAdministrator(db, company.id, req.auth!.userId);
        const request = (
          await db.query(
            "SELECT r.*,u.name,u.email,u.email_verified_at FROM team_join_requests r JOIN users u ON u.id=r.user_id WHERE r.id=$1 AND r.company_id=$2 FOR UPDATE OF r",
            [id, company.id],
          )
        ).rows[0];
        if (!request) throw new HttpError(404, "Request not found.");
        const status = decision === "approve" ? "approved" : "declined";
        if (request.status === status) return { status };
        if (request.status !== "pending")
          throw new HttpError(409, "This request has already been handled.");
        if (!request.email_verified_at)
          throw new HttpError(
            409,
            "This person must verify their email before joining.",
          );
        if (decision === "approve") {
          await db.query(
            "INSERT INTO memberships(user_id,company_id,role) VALUES($1,$2,'member') ON CONFLICT DO NOTHING",
            [request.user_id, company.id],
          );
          await db.query(
            "UPDATE users SET account_type='company',onboarding_completed_at=COALESCE(onboarding_completed_at,now()) WHERE id=$1",
            [request.user_id],
          );
        }
        await db.query(
          "UPDATE team_join_requests SET status=$2,reviewed_by=$3,reviewed_at=now(),updated_at=now() WHERE id=$1",
          [id, status, req.auth!.userId],
        );
        const heading =
          decision === "approve"
            ? `You can now join ${company.name}.`
            : `${company.name} declined your request.`;
        const description =
          decision === "approve"
            ? "Your team access is ready. Open Colabb to continue with your company."
            : "You can continue exploring Colabb or find another company. If this was a mistake, contact your company administrator.";
        await db.query(
          "SELECT connect_notify(NULL,$1,NULL,$2,$3,'team_request_reviewed','team',$4,$5,'/join-company','team_join_result',$6)",
          [
            request.user_id,
            req.auth!.userId,
            `team-result:${id}`,
            heading,
            description,
            id,
          ],
        );
        await queueAccountMail(
          db,
          request.email,
          heading,
          accountEmail(
            heading,
            description,
            origin() + "/join-company",
            decision === "approve" ? "Open your team" : "Open Colabb",
          ),
          new Date(Date.now() + 7 * 86400000),
        );
        return { status };
      });
      flush();
      res.json(result);
    },
  );
  return router;
}
