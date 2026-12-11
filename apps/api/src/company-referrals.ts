import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import type { PoolClient } from "pg";
import { pool, tx, HttpError } from "./db.js";
import {
  requireCompany,
  requireAuth,
  requireVerified,
  hashToken,
  hashPassword,
  createSession,
} from "./auth.js";
import { sessionPayload } from "./accounts.js";
import { accountEmail, queueAccountMail, flushMail } from "./mail.js";
import { reconcileReferrals } from "./referral-progress.js";
import {
  referralCompanyChoice,
  selectReferralCompany,
  referralCompanySetup,
  advanceReferralCompany,
} from "./referral-onboarding.js";
import {
  attributeSharedReferral,
  referralLink,
} from "./referral-attribution.js";
import {
  referralDomain,
  referralCompanySuggestions,
} from "./referral-company-suggestions.js";

const tokenInput = z.string().regex(/^[a-f0-9]{64}$/);
const idInput = z.string().uuid();
const origin = () =>
  (process.env.APP_ORIGIN || "https://colabb.sunhub.com").replace(/\/$/, "");
const flush = () => {
  void flushMail().catch(() => {});
};
async function inviteCompany(db: PoolClient, companyId: string) {
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,61))", [
    companyId,
  ]);
  const c = (
    await db.query(
      "SELECT id,name FROM companies WHERE id=$1 AND listing_status='managed' AND profile_archived_at IS NULL AND NOT is_demo",
      [companyId],
    )
  ).rows[0];
  if (!c)
    throw new HttpError(
      403,
      "Choose an active company to invite other businesses.",
    );
  return c;
}
async function sendInvitation(db: PoolClient, r: any, companyName: string) {
  const inviterName =
    r.inviter_name ||
    (await db.query("SELECT name FROM users WHERE id=$1", [r.invited_by]))
      .rows[0]?.name ||
    "Your contact";
  await db.query("UPDATE company_referrals SET inviter_name=$2 WHERE id=$1", [
    r.id,
    inviterName,
  ]);
  const token = randomBytes(32).toString("hex");
  const expires = new Date(Date.now() + 30 * 86400000);
  await db.query(
    "UPDATE company_referrals SET token_hash=$2,expires_at=$3,last_sent_at=now(),revoked_at=NULL WHERE id=$1",
    [r.id, hashToken(token), expires],
  );
  // Replacing a link also removes any queued message containing the old link.
  await db.query(
    "UPDATE email_outbox SET payload_encrypted=NULL WHERE referral_id=$1 AND sent_at IS NULL",
    [r.id],
  );
  const url = origin() + "/welcome/" + token;
  const message = accountEmail(
    `${r.first_name}, ${inviterName} from ${companyName} invited you to Colabb.`,
    "Meet solar industry companies, share your work, get hired and find companies for your next project. Claim your existing company profile or create one. You will have your own company page and team.",
    url,
    "Join Colabb",
    `This invitation is to the Colabb network, not to join ${companyName}’s team. ${companyName} receives referral credit when your separate company completes onboarding. The invitation expires in 30 days. If you do not want the invitation, open the link and choose Decline.`,
  );
  const mailId = await queueAccountMail(
    db,
    r.email,
    `${inviterName} from ${companyName} invited you to Colabb`,
    { ...message, senderName: `${inviterName} from ${companyName} via Colabb` },
    expires,
  );
  await db.query("UPDATE email_outbox SET referral_id=$2 WHERE id=$1", [
    mailId,
    r.id,
  ]);
}
async function privateInvitation(db: PoolClient, token: string) {
  const r = (
    await db.query(
      `SELECT r.*,c.name AS company_name FROM company_referrals r JOIN companies c ON c.id=r.company_id
    WHERE r.token_hash=$1 AND r.expires_at>now() AND r.revoked_at IS NULL AND r.declined_at IS NULL
      AND c.profile_archived_at IS NULL FOR UPDATE OF r`,
      [hashToken(token)],
    )
  ).rows[0];
  if (!r)
    throw new HttpError(
      404,
      "This invitation has expired or was withdrawn. Ask the company for a new invitation.",
    );
  return r;
}
async function accept(
  db: PoolClient,
  r: any,
  userId: string,
  newAccount = false,
) {
  if (r.accepted_user_id === userId) return;
  if (!newAccount)
    throw new HttpError(
      409,
      "You already have a Colabb account. Referral invitations are for new members.",
    );
  if (r.accepted_user_id)
    throw new HttpError(409, "This invitation has already been accepted.");
  await db.query("SELECT id FROM users WHERE id=$1 FOR UPDATE", [userId]);
  if (
    (
      await db.query(
        "SELECT 1 FROM company_referrals WHERE accepted_user_id=$1",
        [userId],
      )
    ).rowCount
  )
    throw new HttpError(
      409,
      "You have already accepted a Colabb referral. Each new company can be credited once.",
    );
  if (
    (
      await db.query(
        `SELECT 1 FROM memberships m JOIN companies c ON c.id=m.company_id
    WHERE m.user_id=$1 AND (c.id=$2 OR c.first_member_at<$3)`,
        [userId, r.company_id, r.created_at],
      )
    ).rowCount
  )
    throw new HttpError(
      409,
      "You already belong to a Colabb company. Referrals are for separate companies joining for the first time.",
    );
  await db.query("UPDATE users SET account_type='company' WHERE id=$1", [
    userId,
  ]);
  await db.query(
    "UPDATE company_referrals SET accepted_user_id=$2,accepted_at=now(),progress_reason='Complete company onboarding.' WHERE id=$1",
    [r.id, userId],
  );
  await db.query(
    "UPDATE email_outbox SET payload_encrypted=NULL WHERE referral_id=$1 AND sent_at IS NULL",
    [r.id],
  );
}

export function companyReferralRoutes() {
  const router = Router();
  const publicLimit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 40,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error: "Too many attempts. Try again in a few minutes." },
  });
  router.use(["/referrals", "/referral-links"], (_req, res, next) => {
    res.set({
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex, nofollow",
      "Referrer-Policy": "no-referrer",
    });
    next();
  });
  router.get(
    "/referrals",
    requireVerified,
    requireCompany,
    async (req, res) => {
      const companyId = req.auth!.companyId!;
      const [company, items, awards, contribution] = await Promise.all([
        pool.query(
          "SELECT referral_tier,referral_count,referral_visibility_until FROM companies WHERE id=$1 AND profile_archived_at IS NULL",
          [companyId],
        ),
        pool.query(
          `SELECT r.id,r.first_name,r.email,r.created_at,r.expires_at,r.last_sent_at,r.send_count,r.revoked_at,r.declined_at,r.accepted_at,r.qualified_at,r.source,
        suggested.name AS suggested_company_name,
        c.id AS joined_company_id,c.name AS joined_company_name,COALESCE(c.username,c.slug) AS joined_company_slug,COALESCE(NULLIF(r.inviter_name,''),u.name) AS invited_by_name,
        CASE WHEN r.qualified_at IS NOT NULL THEN 'onboarded' WHEN r.declined_at IS NOT NULL THEN 'declined' WHEN r.revoked_at IS NOT NULL THEN 'withdrawn'
          WHEN r.accepted_at<now()-interval '90 days' THEN 'expired' WHEN r.accepted_at IS NOT NULL THEN 'joined'
          WHEN r.expires_at<=now() THEN 'expired' ELSE 'invited' END AS status,
        CASE WHEN mail.sent_at IS NOT NULL THEN 'sent' WHEN mail.attempts>=6 THEN 'failed' WHEN mail.payload_encrypted IS NULL THEN 'cancelled' ELSE 'queued' END AS delivery
        FROM company_referrals r LEFT JOIN users u ON u.id=r.invited_by
        LEFT JOIN companies c ON c.id=r.joined_company_id AND c.profile_archived_at IS NULL
        LEFT JOIN companies suggested ON suggested.id=r.suggested_company_id AND suggested.profile_archived_at IS NULL AND NOT suggested.is_demo
        LEFT JOIN LATERAL (SELECT sent_at,attempts,payload_encrypted FROM email_outbox WHERE referral_id=r.id ORDER BY created_at DESC LIMIT 1) mail ON true
        WHERE r.company_id=$1 ORDER BY r.created_at DESC LIMIT 250`,
          [companyId],
        ),
        pool.query(
          "SELECT tier,earned_at,visibility_until FROM company_referral_awards WHERE company_id=$1 ORDER BY earned_at",
          [companyId],
        ),
        pool.query(
          "SELECT count(*)::int AS invited,count(*) FILTER(WHERE qualified_at IS NOT NULL)::int AS onboarded FROM company_referrals WHERE company_id=$1 AND invited_by=$2",
          [companyId, req.auth!.userId],
        ),
      ]);
      if (!company.rows[0]) throw new HttpError(404, "Company not found.");
      const insights =
        company.rows[0].referral_tier === "platinum"
          ? (
              await pool.query(
                `
        SELECT count(DISTINCT user_id) FILTER(WHERE kind='card_view')::int AS recommendation_viewers,
        count(*) FILTER(WHERE kind='card_view')::int AS recommendation_views,
        (SELECT count(*)::int FROM (SELECT company_id::text AS actor FROM network_follows WHERE followed_company_id=$1 AND created_at>=now()-interval '30 days'
          UNION SELECT 'user:'||user_id FROM individual_follows WHERE company_id=$1 AND created_at>=now()-interval '30 days') follows) AS new_followers
        FROM network_recommendation_events WHERE company_ids @> ARRAY[$1::uuid] AND created_at>=now()-interval '30 days'`,
                [companyId],
              )
            ).rows[0]
          : null;
      res.json({
        ...company.rows[0],
        items: items.rows,
        awards: awards.rows,
        contribution: contribution.rows[0],
        insights,
      });
    },
  );
  router.get(
    "/referrals/company-suggestions",
    requireVerified,
    requireCompany,
    async (req, res) => {
      const domain = referralDomain.parse(req.query.domain);
      res.json({
        domain,
        companies: await referralCompanySuggestions(
          pool,
          domain,
          req.auth!.companyId!,
        ),
      });
    },
  );
  router.get("/referrals/status", requireVerified, async (req, res) => {
    const r = (
      await pool.query(
        `SELECT c.name,c.username,c.slug,r.qualified_at,r.progress_reason,r.accepted_at,
      r.accepted_at>now()-interval '90 days' AS active FROM company_referrals r JOIN companies c ON c.id=r.company_id
      WHERE r.accepted_user_id=$1 AND r.revoked_at IS NULL AND r.declined_at IS NULL`,
        [req.auth!.userId],
      )
    ).rows[0];
    res.json({ referral: r || null });
  });
  router.get("/referrals/company-setup", requireAuth, async (req, res) => {
    const referral = (
      await pool.query(
        "SELECT company_id FROM company_referrals WHERE accepted_user_id=$1 AND revoked_at IS NULL AND declined_at IS NULL",
        [req.auth!.userId],
      )
    ).rows[0];
    res.json({
      setup: await referralCompanySetup(pool, req.auth!.userId),
      referringCompanyId: referral?.company_id || null,
    });
  });
  router.post("/referrals/company-setup", requireAuth, async (req, res) => {
    const body = z
      .object({ company: referralCompanyChoice.optional() })
      .parse(req.body);
    const setup = await tx(async (db) => {
      if (body.company)
        await selectReferralCompany(db, req.auth!.userId, body.company);
      const result = await advanceReferralCompany(db, req.auth!.userId);
      if (result?.role)
        await db.query(
          "UPDATE sessions SET company_id=$1 WHERE token_hash=$2",
          [result.company.id, req.auth!.tokenHash],
        );
      return result;
    });
    if (!setup) throw new HttpError(409, "Choose your company to continue.");
    await reconcileReferrals(req.auth!.userId);
    res.json({
      ...(await sessionPayload(
        req.auth!.userId,
        setup.role ? setup.company.id : req.auth!.companyId,
      )),
      referralSetup: setup,
    });
  });
  router.post(
    "/referrals",
    requireVerified,
    requireCompany,
    async (req, res) => {
      const b = z
        .object({
          firstName: z.string().trim().min(1).max(80),
          email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
          suggestedCompanyId: z.string().uuid().nullish(),
        })
        .parse(req.body);
      const id = await tx(async (db) => {
        const company = await inviteCompany(db, req.auth!.companyId!);
        await db.query(
          "SELECT pg_advisory_xact_lock(hashtextextended($1,60))",
          [b.email],
        );
        if (
          (
            await db.query(
              "SELECT 1 FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.company_id=$1 AND u.email=$2",
              [company.id, b.email],
            )
          ).rowCount
        )
          throw new HttpError(
            400,
            "This person is already on your team. Invite someone from another company.",
          );
        if (
          (await db.query("SELECT 1 FROM users WHERE email=$1", [b.email]))
            .rowCount
        )
          throw new HttpError(
            409,
            "This person already has a Colabb account. Invite someone who hasn’t joined yet.",
          );
        if (
          (
            await db.query(
              "SELECT 1 FROM company_referrals WHERE company_id=$1 AND email=$2",
              [company.id, b.email],
            )
          ).rowCount
        )
          throw new HttpError(
            409,
            "Your company has already invited this email. See the invitation below.",
          );
        const counts = (
          await db.query(
            `SELECT
        (SELECT count(*) FROM company_referrals WHERE company_id=$1 AND send_count>0 AND created_at>now()-interval '1 day') AS company,
        (SELECT count(*) FROM company_referrals WHERE invited_by=$2 AND send_count>0 AND created_at>now()-interval '1 hour') AS sender,
        (SELECT count(*) FROM company_referrals WHERE email=$3 AND send_count>0 AND last_sent_at>now()-interval '30 days') AS recipient,
        EXISTS(SELECT 1 FROM company_referral_email_suppressions WHERE email=$3) AS declined`,
            [company.id, req.auth!.userId, b.email],
          )
        ).rows[0];
        if (counts.company >= 50 || counts.sender >= 10)
          throw new HttpError(
            429,
            "Your invitation limit has been reached. Please try again later.",
          );
        if (counts.recipient >= 3 || counts.declined)
          throw new HttpError(
            409,
            "We can’t send another invitation to this address.",
          );
        if (b.suggestedCompanyId) {
          const matches = await referralCompanySuggestions(
            db,
            b.email.split("@")[1],
            company.id,
          );
          if (!matches.some((c) => c.id === b.suggestedCompanyId))
            throw new HttpError(
              409,
              "This company no longer matches the email domain. Check the company selection and try again.",
            );
        }
        const r = (
          await db.query(
            "INSERT INTO company_referrals(company_id,invited_by,email,first_name,token_hash,expires_at,suggested_company_id) VALUES($1,$2,$3,$4,$5,now()+interval '30 days',$6) RETURNING *",
            [
              company.id,
              req.auth!.userId,
              b.email,
              b.firstName,
              hashToken(randomBytes(32).toString("hex")),
              b.suggestedCompanyId || null,
            ],
          )
        ).rows[0];
        await sendInvitation(db, r, company.name);
        return r.id;
      });
      flush();
      res.status(201).json({ id, delivery: "queued" });
    },
  );
  router.post(
    "/referrals/:id/resend",
    requireVerified,
    requireCompany,
    async (req, res) => {
      const id = idInput.parse(req.params.id);
      await tx(async (db) => {
        const company = await inviteCompany(db, req.auth!.companyId!);
        const r = (
          await db.query(
            "SELECT * FROM company_referrals WHERE id=$1 AND company_id=$2 FOR UPDATE",
            [id, company.id],
          )
        ).rows[0];
        if (!r) throw new HttpError(404, "Invitation not found.");
        if (
          (await db.query("SELECT 1 FROM users WHERE email=$1", [r.email]))
            .rowCount
        )
          throw new HttpError(
            409,
            "This person already has a Colabb account. They don’t need another invitation.",
          );
        if (r.accepted_at || r.declined_at)
          throw new HttpError(
            409,
            "This invitation has already been answered.",
          );
        if (
          r.send_count >= 3 ||
          Date.now() - new Date(r.last_sent_at).getTime() < 86400000
        )
          throw new HttpError(
            429,
            "Wait 24 hours between invitations. Each contact can receive up to three invitations.",
          );
        if (
          (
            await db.query(
              "SELECT 1 FROM company_referral_email_suppressions WHERE email=$1",
              [r.email],
            )
          ).rowCount
        )
          throw new HttpError(409, "This contact has declined invitations.");
        await sendInvitation(db, r, company.name);
        await db.query(
          "UPDATE company_referrals SET send_count=send_count+1 WHERE id=$1",
          [id],
        );
      });
      flush();
      res.json({ delivery: "queued" });
    },
  );
  router.post(
    "/referrals/:id/withdraw",
    requireVerified,
    requireCompany,
    async (req, res) => {
      const id = idInput.parse(req.params.id);
      const result = await pool.query(
        "UPDATE company_referrals SET revoked_at=now() WHERE id=$1 AND company_id=$2 AND accepted_at IS NULL RETURNING id",
        [id, req.auth!.companyId],
      );
      if (!result.rowCount)
        throw new HttpError(
          409,
          "Only an unanswered invitation can be withdrawn.",
        );
      await pool.query(
        "UPDATE email_outbox SET payload_encrypted=NULL WHERE referral_id=$1 AND sent_at IS NULL",
        [id],
      );
      res.json({ ok: true });
    },
  );
  router.get("/referrals/preview/:token", publicLimit, async (req, res) => {
    const token = tokenInput.parse(req.params.token);
    const r = (
      await pool.query(
        `SELECT r.first_name,r.email,r.accepted_user_id,r.qualified_at,r.progress_reason,r.inviter_name,c.id AS company_id,c.name,c.slug,c.username,c.logo_url,c.logo_style,
      EXISTS(SELECT 1 FROM users u WHERE u.email=r.email) AS account_exists,
      CASE WHEN s.id IS NOT NULL THEN json_build_object('id',s.id,'name',s.name,'username',s.username,'slug',s.slug,'logo_url',s.logo_url,'logo_style',s.logo_style,'location',s.location,'type',s.type,'listing_status',s.listing_status) END AS suggested_company
      FROM company_referrals r JOIN companies c ON c.id=r.company_id
      LEFT JOIN companies s ON s.id=r.suggested_company_id AND s.profile_archived_at IS NULL AND NOT s.is_demo
      WHERE r.token_hash=$1 AND r.expires_at>now() AND r.revoked_at IS NULL AND r.declined_at IS NULL AND c.profile_archived_at IS NULL`,
        [hashToken(token)],
      )
    ).rows[0];
    if (!r)
      throw new HttpError(
        404,
        "This invitation has expired or was withdrawn. Ask for a new invitation.",
      );
    const { accepted_user_id, ...visible } = r;
    res.json({
      ...visible,
      emailMatches: req.auth ? req.auth.email === r.email : null,
      accepted: !!accepted_user_id,
      acceptedByCurrentUser: !!req.auth && accepted_user_id === req.auth.userId,
    });
  });
  router.post(
    "/referrals/invitation/:token/register",
    publicLimit,
    async (req, res) => {
      const token = tokenInput.parse(req.params.token);
      const b = z
        .object({
          name: z.string().trim().min(2).max(100),
          password: z.string().min(12, "Use at least 12 characters.").max(128),
          referralCompany: referralCompanyChoice.optional(),
        })
        .parse(req.body);
      if (req.auth)
        throw new HttpError(
          409,
          "You are already signed in. Continue with your invited account.",
        );
      const password = await hashPassword(b.password);
      const result = await tx(async (db) => {
        const r = await privateInvitation(db, token);
        await db.query(
          "SELECT pg_advisory_xact_lock(hashtextextended($1,51))",
          [r.email],
        );
        if (
          r.accepted_at ||
          (await db.query("SELECT 1 FROM users WHERE email=$1", [r.email]))
            .rowCount
        )
          throw new HttpError(
            409,
            "You already have an account. Sign in to continue.",
          );
        const u = (
          await db.query(
            "INSERT INTO users(name,email,password_hash,account_type,email_verified_at) VALUES($1,$2,$3,'company',now()) RETURNING id",
            [b.name, r.email, password],
          )
        ).rows[0];
        await accept(db, r, u.id, true);
        if (b.referralCompany)
          await selectReferralCompany(db, u.id, b.referralCompany);
        const referralSetup = b.referralCompany
          ? await advanceReferralCompany(db, u.id)
          : null;
        await db.query(
          "INSERT INTO auth_events(user_id,event) VALUES($1,'registered_with_company_referral')",
          [u.id],
        );
        return {
          userId: u.id,
          companyId: referralSetup?.role ? referralSetup.company.id : null,
          referralSetup,
        };
      });
      await createSession(
        res,
        result.userId,
        result.companyId,
        req.get("user-agent"),
      );
      res.status(201).json({
        ...(await sessionPayload(result.userId, result.companyId)),
        referralSetup: result.referralSetup,
      });
    },
  );
  router.post(
    "/referrals/invitation/:token/accept",
    publicLimit,
    requireAuth,
    async (req, res) => {
      const token = tokenInput.parse(req.params.token);
      await tx(async (db) => {
        await db.query("SELECT id FROM users WHERE id=$1 FOR UPDATE", [
          req.auth!.userId,
        ]);
        const r = await privateInvitation(db, token);
        if (r.email !== req.auth!.email)
          throw new HttpError(
            403,
            "Sign in with the email address this invitation was sent to.",
          );
        await accept(db, r, req.auth!.userId);
        await db.query(
          "UPDATE users SET email_verified_at=COALESCE(email_verified_at,now()) WHERE id=$1",
          [req.auth!.userId],
        );
      });
      await reconcileReferrals(req.auth!.userId);
      res.json(await sessionPayload(req.auth!.userId, req.auth!.companyId));
    },
  );
  router.post(
    "/referrals/invitation/:token/decline",
    publicLimit,
    async (req, res) => {
      const token = tokenInput.parse(req.params.token);
      await tx(async (db) => {
        const r = await privateInvitation(db, token);
        if (r.accepted_at)
          throw new HttpError(
            409,
            "This invitation has already been accepted.",
          );
        await db.query(
          "INSERT INTO company_referral_email_suppressions(email) VALUES($1) ON CONFLICT DO NOTHING",
          [r.email],
        );
        await db.query(
          "UPDATE company_referrals SET declined_at=now() WHERE email=$1 AND accepted_at IS NULL",
          [r.email],
        );
        await db.query(
          "UPDATE email_outbox SET payload_encrypted=NULL WHERE referral_id IN (SELECT id FROM company_referrals WHERE email=$1 AND declined_at IS NOT NULL) AND sent_at IS NULL",
          [r.email],
        );
      });
      res.json({ ok: true });
    },
  );
  router.post(
    "/referrals/share-link",
    requireVerified,
    requireCompany,
    async (req, res) => {
      const result = await tx(async (db) => {
        const company = await inviteCompany(db, req.auth!.companyId!);
        const code = (
          await db.query(
            `INSERT INTO company_referral_links(company_id,invited_by,code) VALUES($1,$2,$3)
        ON CONFLICT(company_id,invited_by) DO UPDATE SET company_id=EXCLUDED.company_id RETURNING code`,
            [company.id, req.auth!.userId, randomBytes(12).toString("hex")],
          )
        ).rows[0].code;
        const link = await referralLink(db, code);
        return {
          url: origin() + `/join-colabb/${link.username}/${code}`,
          inviter_name: link.inviter_name,
          company_name: link.company_name,
        };
      });
      res.json(result);
    },
  );
  router.get("/referral-links/:code", publicLimit, async (req, res) => {
    const code = z
      .string()
      .regex(/^[a-f0-9]{24}$/)
      .parse(req.params.code);
    const link = await referralLink(pool, code);
    const { invited_by, ...publicLink } = link;
    res.json(publicLink);
  });
  router.post(
    "/referral-links/:code/accept",
    publicLimit,
    requireAuth,
    async (req, res) => {
      const code = z
        .string()
        .regex(/^[a-f0-9]{24}$/)
        .parse(req.params.code);
      await tx((db) => attributeSharedReferral(db, code, req.auth!.userId));
      res.json(await sessionPayload(req.auth!.userId, req.auth!.companyId));
    },
  );
  return router;
}
