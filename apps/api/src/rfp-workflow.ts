import { Router, type Request } from "express";
import { z } from "zod";
import type { PoolClient } from "pg";
import { pool, tx, HttpError } from "./db.js";
import { requireAdmin } from "./auth.js";
type DB = Pick<PoolClient, "query">;
type Dependencies = {
  getRfp: (
    db: DB,
    id: string,
    company: string | null,
    lock?: boolean,
  ) => Promise<any>;
  owner: (r: any, company: string) => void;
  eligible: (db: DB, r: any, company: string) => Promise<void>;
  snapshot: (db: DB, r: any, user: string) => Promise<void>;
  notification: (
    db: DB,
    target: string,
    req: Request,
    r: any,
    kind: string,
    text: string,
    key: string,
  ) => Promise<void>;
};
const uuid = z.string().uuid(),
  version = z.number().int().positive();
const actor = (req: Request) => req.auth!.companyId!;
const today = () => new Date().toISOString().slice(0, 10);
const mismatch = () =>
  new HttpError(
    409,
    "This record changed. Refresh before saving your changes.",
  );
export function rfpWorkflowRoutes(d: Dependencies) {
  const router = Router();
  async function audience(db: DB, r: any) {
    return (
      await db.query(
        `SELECT company_id FROM rfp_invitations WHERE rfp_id=$1 UNION SELECT company_id FROM rfp_proposals WHERE rfp_id=$1 UNION SELECT company_id FROM rfp_questions WHERE rfp_id=$1`,
        [r.id],
      )
    ).rows;
  }
  router.get("/:id/workflow", async (req, res) => {
    const company = req.auth?.companyId || null;
    const r = await d.getRfp(pool, uuid.parse(req.params.id), company);
    const mine = r.company_id === company;
    const [questions, addenda, reviews, job] = await Promise.all([
      pool.query(
        `SELECT q.id,q.question,q.answer,q.shared,q.version,q.created_at,q.answered_at,CASE WHEN $2 OR q.company_id=$3 THEN c.name ELSE NULL END AS company_name FROM rfp_questions q JOIN companies c ON c.id=q.company_id WHERE q.rfp_id=$1 AND ($2 OR q.company_id=$3 OR (q.shared AND q.answer<>'')) ORDER BY q.created_at`,
        [r.id, mine, company],
      ),
      pool.query(
        `SELECT a.id,a.rfp_id,a.version,a.title,a.body,a.previous_deadline,a.deadline,a.created_at,EXISTS(SELECT 1 FROM rfp_addendum_acknowledgements ack WHERE ack.rfp_id=a.rfp_id AND ack.company_id=$2 AND ack.version>=a.version) AS acknowledged FROM rfp_addenda a WHERE a.rfp_id=$1 ORDER BY a.version DESC`,
        [r.id, company],
      ),
      mine
        ? pool.query(
            `SELECT v.*,p.revision AS current_revision,round((v.experience*$3+v.approach*$4+v.commercial*$5)::numeric/10,1) AS score FROM rfp_proposal_reviews v JOIN rfp_proposals p ON p.id=v.proposal_id WHERE p.rfp_id=$1 AND v.reviewer_id=$2`,
            [
              r.id,
              req.auth!.userId,
              r.brief.weights.experience,
              r.brief.weights.approach,
              r.brief.weights.commercial,
            ],
          )
        : Promise.resolve({ rows: [] }),
      mine
        ? pool.query("SELECT id,status FROM jobs WHERE source_rfp_id=$1", [
            r.id,
          ])
        : Promise.resolve({ rows: [] }),
    ]);
    res.json({
      questions: questions.rows,
      addenda: addenda.rows,
      reviews: reviews.rows,
      deliveryJob: job.rows[0] || null,
    });
  });
  router.post("/:id/questions", requireAdmin, async (req, res) => {
    const body = z
      .object({ id: uuid, question: z.string().trim().min(5).max(4000) })
      .strict()
      .parse(req.body);
    const row = await tx(async (db) => {
      const r = await d.getRfp(db, uuid.parse(req.params.id), actor(req), true);
      await d.eligible(db, r, actor(req));
      const existing = await db.query(
        "SELECT * FROM rfp_questions WHERE id=$1 AND rfp_id=$2 AND company_id=$3",
        [body.id, r.id, actor(req)],
      );
      if (existing.rows[0]) return existing.rows[0];
      if (
        r.status !== "open" ||
        (r.brief.clarification || r.brief.deadline) < today()
      )
        throw new HttpError(409, "The question deadline has passed.");
      const count = await db.query(
        "SELECT count(*)::int AS n FROM rfp_questions WHERE rfp_id=$1 AND company_id=$2",
        [r.id, actor(req)],
      );
      if (count.rows[0].n >= 30)
        throw new HttpError(
          429,
          "You have reached the question limit for this RFP.",
        );
      const result = await db.query(
        "INSERT INTO rfp_questions(id,rfp_id,company_id,author_id,question) VALUES($1,$2,$3,$4,$5) RETURNING *",
        [body.id, r.id, actor(req), req.auth!.userId, body.question],
      );
      await d.notification(
        db,
        r.company_id,
        req,
        r,
        "rfp_question",
        "A company asked a question about your RFP.",
        `rfp-question:${body.id}`,
      );
      return result.rows[0];
    });
    res.status(201).json({ question: row });
  });
  router.patch("/:id/questions/:questionId", requireAdmin, async (req, res) => {
    const body = z
      .object({
        expectedVersion: version,
        answer: z.string().trim().min(1).max(10000),
        shared: z.boolean(),
      })
      .strict()
      .parse(req.body);
    await tx(async (db) => {
      const r = await d.getRfp(db, uuid.parse(req.params.id), actor(req), true);
      d.owner(r, actor(req));
      const q = (
        await db.query(
          "SELECT * FROM rfp_questions WHERE id=$1 AND rfp_id=$2 FOR UPDATE",
          [uuid.parse(req.params.questionId), r.id],
        )
      ).rows[0];
      if (!q) throw new HttpError(404, "Question not found.");
      if (q.version !== body.expectedVersion) throw mismatch();
      await db.query(
        "UPDATE rfp_questions SET answer=$2,shared=$3,answered_by=$4,answered_at=now(),updated_at=now(),version=version+1 WHERE id=$1",
        [q.id, body.answer, body.shared, req.auth!.userId],
      );
      const targets = body.shared
        ? await audience(db, r)
        : [{ company_id: q.company_id }];
      if (!targets.some((v) => v.company_id === q.company_id))
        targets.push({ company_id: q.company_id });
      for (const target of targets)
        await d.notification(
          db,
          target.company_id,
          req,
          r,
          "rfp_answer",
          body.shared
            ? "A shared clarification is available."
            : "Your RFP question has been answered.",
          `rfp-answer:${q.id}:${q.version + 1}`,
        );
    });
    res.json({ ok: true });
  });
  router.post("/:id/addenda", requireAdmin, async (req, res) => {
    const body = z
      .object({
        id: uuid,
        expectedVersion: version,
        title: z.string().trim().min(3).max(160),
        body: z.string().trim().min(10).max(10000),
        deadline: z.union([z.literal(""), z.iso.date()]).default(""),
      })
      .strict()
      .parse(req.body);
    await tx(async (db) => {
      const r = await d.getRfp(db, uuid.parse(req.params.id), actor(req), true);
      d.owner(r, actor(req));
      if (
        (
          await db.query(
            "SELECT 1 FROM rfp_addenda WHERE id=$1 AND rfp_id=$2",
            [body.id, r.id],
          )
        ).rowCount
      )
        return;
      if (r.version !== body.expectedVersion) throw mismatch();
      if (r.status !== "open")
        throw new HttpError(409, "Only an open RFP can be amended.");
      if (
        body.deadline &&
        (body.deadline < r.brief.deadline || body.deadline < today())
      )
        throw new HttpError(
          400,
          "The new proposal deadline must be today or later and cannot be earlier than the current deadline.",
        );
      if (body.deadline && body.deadline > r.brief.decision)
        throw new HttpError(
          400,
          `The proposal deadline must be on or before the selection date (${r.brief.decision}).`,
        );
      const next = (
        await db.query(
          "SELECT COALESCE(max(version),0)+1 AS n FROM rfp_addenda WHERE rfp_id=$1",
          [r.id],
        )
      ).rows[0].n;
      await db.query(
        "INSERT INTO rfp_addenda(id,rfp_id,version,author_id,title,body,previous_deadline,deadline) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",
        [
          body.id,
          r.id,
          next,
          req.auth!.userId,
          body.title,
          body.body,
          r.brief.deadline,
          body.deadline || r.brief.deadline,
        ],
      );
      const brief = { ...r.brief, deadline: body.deadline || r.brief.deadline };
      const updated = (
        await db.query(
          "UPDATE rfps SET brief=$2,version=version+1,updated_by=$3,updated_at=now() WHERE id=$1 RETURNING *",
          [r.id, brief, req.auth!.userId],
        )
      ).rows[0];
      await d.snapshot(db, updated, req.auth!.userId);
      for (const target of await audience(db, r))
        await d.notification(
          db,
          target.company_id,
          req,
          updated,
          "rfp_addendum",
          `Addendum ${next} is available. Read and acknowledge it before submitting or revising a proposal.`,
          `rfp-addendum:${body.id}`,
        );
    });
    res.status(201).json({ ok: true });
  });
  router.post("/:id/acknowledgements", requireAdmin, async (req, res) => {
    const body = z.object({ version }).strict().parse(req.body);
    await tx(async (db) => {
      const r = await d.getRfp(db, uuid.parse(req.params.id), actor(req), true);
      await d.eligible(db, r, actor(req));
      const latest = (
        await db.query(
          "SELECT max(version) AS n FROM rfp_addenda WHERE rfp_id=$1",
          [r.id],
        )
      ).rows[0].n;
      if (latest !== body.version) throw mismatch();
      await db.query(
        "INSERT INTO rfp_addendum_acknowledgements(rfp_id,company_id,version,user_id) VALUES($1,$2,$3,$4) ON CONFLICT(rfp_id,company_id) DO UPDATE SET version=EXCLUDED.version,user_id=EXCLUDED.user_id,acknowledged_at=now()",
        [r.id, actor(req), body.version, req.auth!.userId],
      );
    });
    res.json({ ok: true });
  });
  router.put("/:id/reviews/:proposalId", requireAdmin, async (req, res) => {
    const score = z.number().int().min(0).max(10);
    const body = z
      .object({
        proposalRevision: version,
        expectedVersion: z.number().int().min(0),
        experience: score,
        approach: score,
        commercial: score,
        notes: z.string().trim().max(3000),
        shortlisted: z.boolean(),
      })
      .strict()
      .parse(req.body);
    await tx(async (db) => {
      const r = await d.getRfp(db, uuid.parse(req.params.id), actor(req), true);
      d.owner(r, actor(req));
      const pid = uuid.parse(req.params.proposalId);
      const p = (
        await db.query(
          "SELECT revision FROM rfp_proposals WHERE id=$1 AND rfp_id=$2 AND submitted IS NOT NULL",
          [pid, r.id],
        )
      ).rows[0];
      if (!p) throw new HttpError(404, "Submitted proposal not found.");
      if (p.revision !== body.proposalRevision) throw mismatch();
      const old = (
        await db.query(
          "SELECT version FROM rfp_proposal_reviews WHERE proposal_id=$1 AND reviewer_id=$2",
          [pid, req.auth!.userId],
        )
      ).rows[0];
      if ((old?.version || 0) !== body.expectedVersion) throw mismatch();
      await db.query(
        "INSERT INTO rfp_proposal_reviews(proposal_id,reviewer_id,proposal_revision,experience,approach,commercial,notes,shortlisted) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(proposal_id,reviewer_id) DO UPDATE SET proposal_revision=EXCLUDED.proposal_revision,experience=EXCLUDED.experience,approach=EXCLUDED.approach,commercial=EXCLUDED.commercial,notes=EXCLUDED.notes,shortlisted=EXCLUDED.shortlisted,version=rfp_proposal_reviews.version+1,updated_at=now()",
        [
          pid,
          req.auth!.userId,
          p.revision,
          body.experience,
          body.approach,
          body.commercial,
          body.notes,
          body.shortlisted,
        ],
      );
    });
    res.json({ ok: true });
  });
  router.post("/:id/delivery", requireAdmin, async (req, res) => {
    const body = z
      .object({ expectedVersion: version })
      .strict()
      .parse(req.body);
    const job = await tx(async (db) => {
      const r = await d.getRfp(db, uuid.parse(req.params.id), actor(req), true);
      d.owner(r, actor(req));
      const existing = (
        await db.query("SELECT id FROM jobs WHERE source_rfp_id=$1", [r.id])
      ).rows[0];
      if (existing) return existing;
      if (r.version !== body.expectedVersion) throw mismatch();
      if (r.status !== "selected")
        throw new HttpError(
          409,
          "Choose a proposal before preparing delivery.",
        );
      await d.eligible(db, r, r.selected_company_id);
      const selected = (
        await db.query(
          "SELECT p.submitted,c.name FROM rfp_proposals p JOIN companies c ON c.id=p.company_id WHERE p.id=$1",
          [r.selected_proposal_id],
        )
      ).rows[0];
      const description = [
        r.brief.description,
        `Selected company: ${selected.name}`,
        `RFP: ${r.brief.title}`,
        "Deliverables:",
        ...r.brief.deliverables.map((v: any) => `• ${v.text}`),
        "Proposed approach:",
        selected.submitted.approach,
        "Proposed schedule:",
        selected.submitted.schedule,
        "Proposed commercial terms (confirm before awarding):",
        selected.submitted.commercial,
      ]
        .filter(Boolean)
        .join("\n\n")
        .slice(0, 10000);
      return (
        await db.query(
          "INSERT INTO jobs(hiring_company_id,author_id,title,description,trade,location,start_window,visibility,status,source_rfp_id) VALUES($1,$2,$3,$4,'other',$5,$6,'invite_only','draft',$7) RETURNING id",
          [
            actor(req),
            req.auth!.userId,
            r.brief.title.slice(0, 160),
            description,
            r.brief.site.slice(0, 160),
            r.brief.mobilisation || "",
            r.id,
          ],
        )
      ).rows[0];
    });
    res.status(201).json({ job });
  });
  return router;
}
