import { Router, type Request, type Response } from "express";
import { rfpWorkflowRoutes } from "./rfp-workflow.js";
import { queueRfpMail } from "./rfp-notifications.js";
import { z } from "zod";
import multer from "multer";
import path from "node:path";
import os from "node:os";
import fs from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { fileTypeFromBuffer } from "file-type";
import type { PoolClient } from "pg";
import { pool, tx, HttpError } from "./db.js";
import { requireCompany, requireAdmin } from "./auth.js";
import { storeFile, deleteStored, sendStored, checkQuota } from "./storage.js";
import type {
  RfpBrief,
  RfpRecord,
  RfpProposal,
  RfpFile,
  RfpProposalInput,
} from "./shared/rfp.js";

type DB = Pick<PoolClient, "query">;
const uuid = z.string().uuid();
const version = z.number().int().min(1).max(2147483646);
const text = (max = 2000) => z.string().trim().max(max).default("");
const date = z.union([z.literal(""), z.iso.date()]).default("");
const files = z
  .array(uuid)
  .max(20)
  .refine(
    (a) => new Set(a).size === a.length,
    "Each file can only be attached once.",
  )
  .default([]);
export const rfpBriefInput = z
  .object({
    title: text(180),
    projectType: text(180),
    description: text(15000),
    systemSize: text(30),
    systemUnit: z
      .enum(["kW DC", "MW DC", "kW AC", "MW AC", "kWh", "MWh"])
      .default("kW DC"),
    site: text(500),
    scope: z
      .array(
        z.enum([
          "Design",
          "Procurement",
          "Construction",
          "Commissioning",
          "O&M",
        ]),
      )
      .max(5)
      .default([]),
    deliverables: z
      .array(
        z.object({ id: z.string().min(1).max(100), text: text(1000) }).strict(),
      )
      .max(50)
      .default([]),
    module: text(),
    inverter: text(),
    storage: text(),
    access: text(),
    shutdown: text(),
    interconnection: text(),
    fileIds: files,
    mode: z.enum(["build", "upload"]).default("build"),
    submission: z
      .object({
        approach: z.boolean(),
        team: z.boolean(),
        schedule: z.boolean(),
        commercial: z.boolean(),
        documents: z.boolean(),
      })
      .strict()
      .default({
        approach: true,
        team: true,
        schedule: true,
        commercial: true,
        documents: false,
      }),
    deadline: date,
    decision: date,
    mobilisation: date,
    clarification: date,
    notes: text(10000),
    weights: z
      .object({
        experience: z.number().int().min(0).max(100),
        approach: z.number().int().min(0).max(100),
        commercial: z.number().int().min(0).max(100),
      })
      .strict()
      .default({ experience: 40, approach: 35, commercial: 25 }),
    visibility: z.enum(["public", "invite_only"]).default("public"),
  })
  .strict();
export const rfpProposalInput = z
  .object({
    approach: text(20000),
    team: text(10000),
    schedule: text(10000),
    commercial: text(15000),
    fileIds: files,
  })
  .strict();
const mutation = z.object({ expectedVersion: version }).strict();
const iso = (v: any) => (v ? new Date(v).toISOString() : null);
const companyFields = `c.id,c.name,c.logo_url,c.location,c.services,c.type`;
const companyObject = `jsonb_build_object('id',c.id,'name',c.name,'logo_url',c.logo_url,'location',c.location,'services',c.services,'type',c.type)`;
const cleanFile = (f: any): RfpFile => ({
  id: f.id,
  name: f.original_name,
  bytes: Number(f.size),
  type: f.mime_type,
  url: `/api/rfps/files/${f.id}`,
});
const actor = (req: Request) => req.auth!.companyId!;
const readerCompany = (req: Request) => req.auth?.companyId || null;
// A visitor only sees published, real, public briefs from active companies.
// Existing company-specific access still checks invitations, demo scope and blocks.
const publicRfp = `r.visibility='public' AND r.status<>'draft' AND NOT r.is_demo AND c.profile_archived_at IS NULL`;
function requireVersion(current: number, expected: number) {
  if (current !== expected)
    throw new HttpError(
      409,
      "This record changed in another window. Refresh it before saving.",
    );
}
export function validateRfpForPublication(
  b: RfpBrief,
  today = new Date().toISOString().slice(0, 10),
) {
  if (b.title.length < 5)
    throw new HttpError(400, "Add a project title of at least 5 characters.");
  if (!b.site) throw new HttpError(400, "Add the site and location.");
  if (
    !/^\d+(?:\.\d{1,6})?$/.test(b.systemSize) ||
    Number(b.systemSize) <= 0 ||
    Number(b.systemSize) > 1e9
  )
    throw new HttpError(400, "Enter a valid system size greater than zero.");
  if (!b.scope.length)
    throw new HttpError(400, "Choose at least one part of the scope.");
  if (new Set(b.scope).size !== b.scope.length)
    throw new HttpError(400, "Select each scope only once.");
  if (
    (b.mode === "build" && !b.deliverables.length) ||
    b.deliverables.some((d) => !d.text)
  )
    throw new HttpError(
      400,
      "Fill in or remove empty deliverables and include at least one when building your brief.",
    );
  if (new Set(b.deliverables.map((d) => d.id)).size !== b.deliverables.length)
    throw new HttpError(400, "Deliverables must have unique identifiers.");
  if (b.mode === "upload" && !b.fileIds.length)
    throw new HttpError(400, "Upload the existing RFP document.");
  if (!Object.values(b.submission).some(Boolean))
    throw new HttpError(400, "Choose at least one proposal requirement.");
  if (!b.deadline || b.deadline < today)
    throw new HttpError(400, "Choose today or a future proposals deadline.");
  if (!b.decision || b.decision < b.deadline)
    throw new HttpError(
      400,
      "Selection must be on or after the proposal deadline.",
    );
  if (!b.mobilisation || b.mobilisation < b.decision)
    throw new HttpError(400, "Mobilisation must be on or after selection.");
  if (b.clarification && b.clarification > b.deadline)
    throw new HttpError(
      400,
      "Questions must close on or before proposals are due.",
    );
  if (Object.values(b.weights).reduce((a, b) => a + b, 0) !== 100)
    throw new HttpError(400, "Evaluation weights must total 100%.");
}
export function validateRfpProposal(b: RfpProposalInput, brief: RfpBrief) {
  for (const field of ["approach", "team", "schedule", "commercial"] as const)
    if (brief.submission[field] && !b[field].trim())
      throw new HttpError(
        400,
        `Complete the required ${field === "approach" ? "technical approach" : field === "commercial" ? "commercial proposal" : field} section.`,
      );
  if (brief.submission.documents && !b.fileIds.length)
    throw new HttpError(400, "Attach the required supporting documents.");
}
async function getRfp(
  db: DB,
  id: string,
  company: string | null,
  lock = false,
) {
  const { rows } = await db.query(
    `SELECT r.*,${companyObject} AS company_details FROM rfps r JOIN companies c ON c.id=r.company_id WHERE r.id=$1 AND (($2::uuid IS NULL AND ${publicRfp}) OR ($2::uuid IS NOT NULL AND rfp_can_read(r.id,$2))) ${lock ? "FOR UPDATE OF r" : ""}`,
    [id, company],
  );
  if (!rows[0]) throw new HttpError(404, "RFP not found.");
  return rows[0];
}
function owner(r: any, company: string) {
  if (r.company_id !== company)
    throw new HttpError(
      403,
      "Only the company that posted this RFP can manage it.",
    );
}
function open(r: any) {
  if (r.status !== "open")
    throw new HttpError(409, "This RFP is not accepting proposals.");
  if (r.brief.deadline < new Date().toISOString().slice(0, 10))
    throw new HttpError(409, "The proposal deadline has passed.");
}
async function eligible(db: DB, rfp: any, company: string) {
  const result = await db.query(
    `SELECT 1 FROM companies c WHERE c.id=$1 AND c.id<>$2 AND c.is_demo=$3 AND c.listing_status='managed' AND c.profile_archived_at IS NULL AND EXISTS(SELECT 1 FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.company_id=c.id AND m.role IN ('owner','admin') AND u.email_verified_at IS NOT NULL) AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.blocker_id=c.id AND b.blocked_id=$2) OR (b.blocker_id=$2 AND b.blocked_id=c.id))`,
    [company, rfp.company_id, rfp.is_demo],
  );
  if (!result.rowCount)
    throw new HttpError(
      403,
      "This company is not eligible to participate in this RFP.",
    );
}
async function checkFiles(
  db: DB,
  ids: string[],
  rfp: string,
  company: string,
  purpose: string,
) {
  if (!ids.length) return;
  const r = await db.query(
    "SELECT id FROM rfp_files WHERE id=ANY($1::uuid[]) AND rfp_id=$2 AND company_id=$3 AND purpose=$4",
    [ids, rfp, company, purpose],
  );
  if (r.rowCount !== ids.length)
    throw new HttpError(
      400,
      "One or more files are unavailable or belong to another company or RFP.",
    );
}
async function presentFiles(db: DB, ids: string[]) {
  if (!ids?.length) return [];
  const { rows } = await db.query(
    "SELECT * FROM rfp_files WHERE id=ANY($1::uuid[]) ORDER BY array_position($1::uuid[],id)",
    [ids],
  );
  return rows.map(cleanFile);
}
async function presentRfp(db: DB, r: any, req: Request): Promise<RfpRecord> {
  const company = readerCompany(req),
    mine = r.company_id === company;
  const {
    rows: [counts],
  } = await db.query(
    `SELECT (SELECT count(*)::int FROM rfp_invitations WHERE rfp_id=$1) AS invitations,(SELECT count(*)::int FROM rfp_proposals WHERE rfp_id=$1 AND submitted IS NOT NULL) AS proposals,EXISTS(SELECT 1 FROM rfp_invitations WHERE rfp_id=$1 AND company_id=$2) AS invited,EXISTS(SELECT 1 FROM rfp_saved WHERE rfp_id=$1 AND user_id=$3) AS saved,EXISTS(SELECT 1 FROM companies c WHERE c.id=$2 AND c.id<>$4 AND c.is_demo=$5 AND c.listing_status='managed' AND c.profile_archived_at IS NULL AND EXISTS(SELECT 1 FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.company_id=c.id AND m.role IN ('owner','admin') AND u.email_verified_at IS NOT NULL)) AS eligible`,
    [r.id, company, req.auth?.userId || null, r.company_id, r.is_demo],
  );
  return {
    ...r.brief,
    id: r.id,
    company: r.company_id,
    publisherCompany: r.company_id,
    companyDetails: r.company_details,
    status: r.status,
    version: r.version,
    visibility: r.visibility,
    files: await presentFiles(db, r.brief.fileIds),
    createdAt: iso(r.created_at)!,
    updatedAt: iso(r.updated_at)!,
    publishedAt: iso(r.published_at),
    selectedCompany: r.selected_company_id,
    selectedProposalId: company ? r.selected_proposal_id : null,
    invited: counts.invited,
    saved: counts.saved,
    invitationCount: mine ? counts.invitations : 0,
    proposalCount: mine ? counts.proposals : 0,
    canManage: mine && ["owner", "admin"].includes(req.auth?.role || ""),
    canRespond:
      !mine &&
      r.status === "open" &&
      r.brief.deadline >= new Date().toISOString().slice(0, 10) &&
      counts.eligible &&
      !!req.auth?.emailVerified &&
      ["owner", "admin"].includes(req.auth?.role || ""),
  };
}
async function presentProposal(
  db: DB,
  p: any,
  r: any,
  company: string,
): Promise<RfpProposal> {
  const own = p.company_id === company,
    content = own ? p.draft : p.submitted;
  return {
    ...content,
    id: p.id,
    rfpId: p.rfp_id,
    company: p.company_id,
    companyDetails: p.company_details,
    files: await presentFiles(db, content.fileIds),
    version: p.version,
    revision: p.revision,
    status: !p.submitted
      ? "draft"
      : r.selected_proposal_id === p.id
        ? "selected"
        : r.status === "selected"
          ? "not_selected"
          : "submitted",
    submittedAt: iso(p.submitted_at),
    hasUnsubmittedChanges: own && p.submitted_version !== p.version,
    createdAt: iso(p.created_at)!,
    updatedAt: iso(p.updated_at)!,
  };
}
async function proposals(db: DB, r: any, company: string) {
  const { rows } = await db.query(
    `SELECT p.*,${companyObject} AS company_details FROM rfp_proposals p JOIN companies c ON c.id=p.company_id WHERE p.rfp_id=$1 AND (p.company_id=$2 OR ($3 AND p.submitted IS NOT NULL)) ORDER BY p.submitted_at DESC NULLS LAST`,
    [r.id, company, r.company_id === company],
  );
  return Promise.all(rows.map((p) => presentProposal(db, p, r, company)));
}
async function invitations(db: DB, r: any, company: string) {
  const { rows } = await db.query(
    `SELECT i.company_id AS "companyId",i.created_at AS "invitedAt",${companyObject} AS company FROM rfp_invitations i JOIN companies c ON c.id=i.company_id WHERE i.rfp_id=$1 AND ($2 OR i.company_id=$3) ORDER BY i.created_at`,
    [r.id, r.company_id === company, company],
  );
  return rows;
}
async function snapshot(db: DB, r: any, user: string) {
  await db.query(
    "INSERT INTO rfp_versions(rfp_id,version,brief,status,author_id) VALUES($1,$2,$3,$4,$5)",
    [r.id, r.version, r.brief, r.status, user],
  );
}
async function notification(
  db: DB,
  target: string,
  req: Request,
  r: any,
  kind: string,
  text: string,
  key: string,
) {
  await db.query(
    `SELECT connect_notify($1,NULL,$2,$3,$4,$5,'requests',$6,$7,$8,'rfp',$9)`,
    [
      target,
      actor(req),
      req.auth!.userId,
      key,
      kind,
      r.brief.title,
      text,
      `/network/rfps/${r.id}`,
      r.id,
    ],
  );
  await queueRfpMail(db, target, r, text, key, req.auth!.userId);
}
const upload = multer({
  dest: os.tmpdir(),
  limits: { fileSize: 90 * 1024 * 1024, files: 1, fields: 1, fieldSize: 30 },
}).single("file");
async function sniff(file: Express.Multer.File) {
  const handle = await fs.open(file.path, "r");
  let buffer: Buffer;
  try {
    buffer = Buffer.alloc(Math.min(file.size, 8192));
    await handle.read(buffer, 0, buffer.length, 0);
  } finally {
    await handle.close();
  }
  const type = await fileTypeFromBuffer(buffer).catch(() => undefined);
  const ext = path.extname(file.originalname).toLowerCase();
  const allowed: Record<string, string[]> = {
    ".pdf": ["application/pdf"],
    ".png": ["image/png"],
    ".jpg": ["image/jpeg"],
    ".jpeg": ["image/jpeg"],
    ".webp": ["image/webp"],
    ".zip": ["application/zip"],
    ".doc": ["application/x-cfb"],
    ".xls": ["application/x-cfb"],
    ".docx": [
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/zip",
    ],
    ".xlsx": [
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "application/zip",
    ],
  };
  if (ext === ".dwg" && /^AC10[0-9]{2}/.test(buffer.toString("ascii", 0, 6)))
    return "application/acad";
  if (
    ext === ".dxf" &&
    (/AutoCAD Binary DXF/.test(buffer.toString("ascii", 0, 24)) ||
      /^\s*0\s+SECTION\s+2\s+(HEADER|ENTITIES)/.test(buffer.toString("ascii")))
  )
    return "application/dxf";
  if (!type || !allowed[ext]?.includes(type.mime))
    throw new HttpError(
      400,
      "Use a valid PDF, image, office document, DWG, DXF or ZIP file.",
    );
  // ZIP/office files are downloaded, never rendered as HTML or executed.
  return type.mime;
}
export function rfpRoutes() {
  const router = Router();
  router.use((req, res, next) => {
    // Only these reading endpoints support visitors. Everything else, including
    // proposal reads and all mutations, still requires a company membership.
    const publicRead =
      ["GET", "HEAD"].includes(req.method) &&
      (req.path === "/" ||
        /^\/(?:files\/[0-9a-f-]{36}|[0-9a-f-]{36}(?:\/workflow)?)\/?$/i.test(
          req.path,
        ));
    if (publicRead) next();
    else requireCompany(req, res, next);
  });
  router.use(
    rfpWorkflowRoutes({ getRfp, owner, eligible, snapshot, notification }),
  );
  router.get("/", async (req, res) => {
    const query = z
      .object({
        view: z.enum(["browse", "mine", "invited", "saved"]).default("browse"),
        q: text(200),
        scope: z
          .enum([
            "Design",
            "Procurement",
            "Construction",
            "Commissioning",
            "O&M",
          ])
          .optional(),
        limit: z.coerce.number().int().min(1).max(100).default(50),
        offset: z.coerce.number().int().min(0).max(100000).default(0),
        page: z.coerce.number().int().min(1).max(2001).optional(),
      })
      .parse(req.query);
    if (query.view !== "browse" && !readerCompany(req))
      throw new HttpError(
        req.auth ? 403 : 401,
        "Join a company to view your RFPs, invitations and saved projects.",
      );
    const { rows } = await pool.query(
      `SELECT r.*,${companyObject} AS company_details FROM rfps r JOIN companies c ON c.id=r.company_id WHERE (($1::uuid IS NULL AND ${publicRfp}) OR ($1::uuid IS NOT NULL AND rfp_can_read(r.id,$1))) AND CASE $2 WHEN 'mine' THEN r.company_id=$1 WHEN 'invited' THEN EXISTS(SELECT 1 FROM rfp_invitations i WHERE i.rfp_id=r.id AND i.company_id=$1) WHEN 'saved' THEN EXISTS(SELECT 1 FROM rfp_saved s WHERE s.rfp_id=r.id AND s.user_id=$3) ELSE r.status<>'draft' END AND ($4='' OR concat_ws(' ',r.brief->>'title',r.brief->>'site',r.brief->>'description') ILIKE '%'||$4||'%') AND ($5::text IS NULL OR (r.brief->'scope') ? $5) ORDER BY r.updated_at DESC,r.id LIMIT $6 OFFSET $7`,
      [
        readerCompany(req),
        query.view,
        req.auth?.userId || null,
        query.q,
        query.scope || null,
        query.limit + 1,
        query.page ? (query.page - 1) * query.limit : query.offset,
      ],
    );
    res.json({
      rfps: await Promise.all(
        rows.slice(0, query.limit).map((r) => presentRfp(pool, r, req)),
      ),
      hasMore: rows.length > query.limit,
      limit: query.limit,
      offset: query.page ? (query.page - 1) * query.limit : query.offset,
      page: query.page || Math.floor(query.offset / query.limit) + 1,
    });
  });
  router.post("/", requireAdmin, async (req, res) => {
    const { brief } = z
      .object({ brief: rfpBriefInput })
      .strict()
      .parse(req.body);
    if (brief.fileIds.length)
      throw new HttpError(400, "Create the draft before attaching files.");
    const result = await tx(async (db) => {
      const {
        rows: [r],
      } = await db.query(
        `INSERT INTO rfps(company_id,created_by,updated_by,brief,visibility,is_demo) SELECT id,$2,$2,$3,$4,is_demo FROM companies WHERE id=$1 RETURNING *`,
        [actor(req), req.auth!.userId, brief, brief.visibility],
      );
      await snapshot(db, r, req.auth!.userId);
      return presentRfp(db, await getRfp(db, r.id, actor(req)), req);
    });
    res.status(201).json({ rfp: result });
  });
  router.get("/files/:fileId", async (req, res) => {
    const id = uuid.parse(req.params.fileId);
    const {
      rows: [file],
    } = await pool.query("SELECT * FROM rfp_files WHERE id=$1", [id]);
    if (!file) throw new HttpError(404, "File not found.");
    const company = readerCompany(req);
    const r = await getRfp(pool, file.rfp_id, company);
    let allowed = file.company_id === company;
    if (file.purpose === "brief")
      allowed = allowed || (r.brief.fileIds || []).includes(file.id);
    else if (r.company_id === company) {
      const p = await pool.query(
        `SELECT 1 FROM rfp_proposals WHERE rfp_id=$1 AND company_id=$2 AND submitted IS NOT NULL AND (submitted->'fileIds') ? $3`,
        [r.id, file.company_id, id],
      );
      allowed = Boolean(p.rowCount);
    }
    if (!allowed) throw new HttpError(404, "File not found.");
    const inline =
      req.query.preview === "1" &&
      ["application/pdf", "image/jpeg", "image/png", "image/webp"].includes(
        file.mime_type,
      );
    res.set({
      "Content-Type": file.mime_type,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${file.original_name.replace(/[^a-zA-Z0-9._ -]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(file.original_name)}`,
    });
    await sendStored(req, res, file.storage_backend, file.storage_key);
  });
  router.get("/:id", async (req, res) => {
    const company = readerCompany(req);
    const r = await getRfp(pool, uuid.parse(req.params.id), company);
    res.json({
      rfp: await presentRfp(pool, r, req),
      proposals: company ? await proposals(pool, r, company) : [],
      invitations: company ? await invitations(pool, r, company) : [],
    });
  });
  router.patch("/:id", requireAdmin, async (req, res) => {
    const body = z
      .object({ expectedVersion: version, brief: rfpBriefInput })
      .strict()
      .parse(req.body);
    const result = await tx(async (db) => {
      const r = await getRfp(db, uuid.parse(req.params.id), actor(req), true);
      owner(r, actor(req));
      requireVersion(r.version, body.expectedVersion);
      if (r.status !== "draft")
        throw new HttpError(
          409,
          "Published RFPs cannot be rewritten. Close this RFP and create a new brief if the scope changes.",
        );
      await checkFiles(db, body.brief.fileIds, r.id, actor(req), "brief");
      const {
        rows: [updated],
      } = await db.query(
        "UPDATE rfps SET brief=$2,visibility=$3,version=version+1,updated_by=$4,updated_at=now() WHERE id=$1 RETURNING *",
        [r.id, body.brief, body.brief.visibility, req.auth!.userId],
      );
      await snapshot(db, updated, req.auth!.userId);
      return presentRfp(
        db,
        { ...updated, company_details: r.company_details },
        req,
      );
    });
    res.json({ rfp: result });
  });
  for (const action of ["publish", "close"] as const)
    router.post(`/:id/${action}`, requireAdmin, async (req, res) => {
      const body = mutation.parse(req.body);
      const result = await tx(async (db) => {
        const r = await getRfp(db, uuid.parse(req.params.id), actor(req), true);
        owner(r, actor(req));
        requireVersion(r.version, body.expectedVersion);
        if (action === "publish") {
          if (r.status !== "draft")
            throw new HttpError(409, "This RFP has already been published.");
          validateRfpForPublication(r.brief);
          await checkFiles(db, r.brief.fileIds, r.id, actor(req), "brief");
        } else if (r.status !== "open")
          throw new HttpError(409, "Only an open RFP can be closed.");
        const {
          rows: [updated],
        } = await db.query(
          `UPDATE rfps SET status=$2,version=version+1,updated_by=$3,updated_at=now(),published_at=CASE WHEN $2='open' THEN now() ELSE published_at END WHERE id=$1 RETURNING *`,
          [r.id, action === "publish" ? "open" : "closed", req.auth!.userId],
        );
        await snapshot(db, updated, req.auth!.userId);
        return presentRfp(
          db,
          { ...updated, company_details: r.company_details },
          req,
        );
      });
      res.json({ rfp: result });
    });
  router.put("/:id/saved", async (req, res) => {
    const { saved } = z.object({ saved: z.boolean() }).strict().parse(req.body);
    const r = await getRfp(pool, uuid.parse(req.params.id), actor(req));
    if (saved)
      await pool.query(
        "INSERT INTO rfp_saved(rfp_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING",
        [r.id, req.auth!.userId],
      );
    else
      await pool.query("DELETE FROM rfp_saved WHERE rfp_id=$1 AND user_id=$2", [
        r.id,
        req.auth!.userId,
      ]);
    res.json({ saved });
  });
  router.get("/:id/invitation-candidates", async (req, res) => {
    const r = await getRfp(pool, uuid.parse(req.params.id), actor(req));
    owner(r, actor(req));
    const q = text(200).parse(req.query.q);
    const { rows } = await pool.query(
      `SELECT ${companyFields},EXISTS(SELECT 1 FROM rfp_invitations i WHERE i.rfp_id=$1 AND i.company_id=c.id) AS invited FROM companies c WHERE c.id<>$2 AND c.is_demo=$3 AND c.listing_status='managed' AND c.profile_archived_at IS NULL AND EXISTS(SELECT 1 FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.company_id=c.id AND m.role IN ('owner','admin') AND u.email_verified_at IS NOT NULL) AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.blocker_id=c.id AND b.blocked_id=$2) OR (b.blocker_id=$2 AND b.blocked_id=c.id)) AND ($4='' OR c.name ILIKE '%'||$4||'%') ORDER BY c.name,c.id LIMIT 100`,
      [r.id, actor(req), r.is_demo, q],
    );
    res.json({ companies: rows });
  });
  router.post("/:id/invitations", requireAdmin, async (req, res) => {
    const { companyIds } = z
      .object({
        companyIds: z
          .array(uuid)
          .min(1)
          .max(50)
          .refine(
            (ids) => new Set(ids).size === ids.length,
            "Choose each company once.",
          ),
      })
      .strict()
      .parse(req.body);
    const result = await tx(async (db) => {
      const r = await getRfp(db, uuid.parse(req.params.id), actor(req), true);
      owner(r, actor(req));
      open(r);
      for (const id of companyIds) await eligible(db, r, id);
      for (const id of companyIds) {
        const added = await db.query(
          "INSERT INTO rfp_invitations(rfp_id,company_id,invited_by) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING company_id",
          [r.id, id, req.auth!.userId],
        );
        if (added.rowCount)
          await notification(
            db,
            id,
            req,
            r,
            "rfp_invitation",
            "Invited your company to submit a proposal.",
            `rfp-invitation:${r.id}:${id}`,
          );
      }
      return invitations(db, r, actor(req));
    });
    res.json({ invitations: result });
  });
  router.get("/:id/proposals", async (req, res) => {
    const r = await getRfp(pool, uuid.parse(req.params.id), actor(req));
    res.json({ proposals: await proposals(pool, r, actor(req)) });
  });
  router.put("/:id/proposal", requireAdmin, async (req, res) => {
    const body = z
      .object({
        expectedVersion: z.number().int().min(0),
        proposal: rfpProposalInput,
      })
      .strict()
      .parse(req.body);
    const result = await tx(async (db) => {
      const r = await getRfp(db, uuid.parse(req.params.id), actor(req), true);
      open(r);
      await eligible(db, r, actor(req));
      await checkFiles(db, body.proposal.fileIds, r.id, actor(req), "proposal");
      const {
        rows: [existing],
      } = await db.query(
        "SELECT * FROM rfp_proposals WHERE rfp_id=$1 AND company_id=$2 FOR UPDATE",
        [r.id, actor(req)],
      );
      requireVersion(existing?.version || 0, body.expectedVersion);
      let p;
      if (existing) {
        p = (
          await db.query(
            "UPDATE rfp_proposals SET draft=$2,version=version+1,author_id=$3,updated_at=now() WHERE id=$1 RETURNING *",
            [existing.id, body.proposal, req.auth!.userId],
          )
        ).rows[0];
      } else {
        p = (
          await db.query(
            "INSERT INTO rfp_proposals(rfp_id,company_id,author_id,draft) VALUES($1,$2,$3,$4) RETURNING *",
            [r.id, actor(req), req.auth!.userId, body.proposal],
          )
        ).rows[0];
      }
      p.company_details = (
        await db.query(
          `SELECT ${companyObject} AS company FROM companies c WHERE id=$1`,
          [actor(req)],
        )
      ).rows[0].company;
      return presentProposal(db, p, r, actor(req));
    });
    res.json({ proposal: result });
  });
  router.post("/:id/proposal/submit", requireAdmin, async (req, res) => {
    const body = mutation.parse(req.body);
    const result = await tx(async (db) => {
      const r = await getRfp(db, uuid.parse(req.params.id), actor(req), true);
      open(r);
      await eligible(db, r, actor(req));
      const amendment = (
        await db.query(
          `SELECT COALESCE(max(a.version),0) AS latest,COALESCE((SELECT version FROM rfp_addendum_acknowledgements WHERE rfp_id=$1 AND company_id=$2),0) AS acknowledged FROM rfp_addenda a WHERE a.rfp_id=$1`,
          [r.id, actor(req)],
        )
      ).rows[0];
      if (amendment.latest > amendment.acknowledged)
        throw new HttpError(
          409,
          "Read and acknowledge the latest addendum in Questions & updates before submitting.",
        );
      const {
        rows: [p],
      } = await db.query(
        "SELECT * FROM rfp_proposals WHERE rfp_id=$1 AND company_id=$2 FOR UPDATE",
        [r.id, actor(req)],
      );
      if (!p) throw new HttpError(404, "Save your proposal before submitting.");
      requireVersion(p.version, body.expectedVersion);
      if (p.submitted_version === p.version)
        return (await proposals(db, r, actor(req)))[0];
      validateRfpProposal(p.draft, r.brief);
      await checkFiles(db, p.draft.fileIds, r.id, actor(req), "proposal");
      await db.query(
        "UPDATE rfp_proposals SET submitted=draft,submitted_version=version,revision=revision+1,submitted_at=now(),updated_at=now() WHERE id=$1",
        [p.id],
      );
      await db.query(
        "INSERT INTO rfp_proposal_versions(proposal_id,revision,proposal,rfp_version,author_id) VALUES($1,$2,$3,$4,$5)",
        [p.id, p.revision + 1, p.draft, r.version, req.auth!.userId],
      );
      await notification(
        db,
        r.company_id,
        req,
        r,
        "rfp_proposal",
        p.revision
          ? "Updated a proposal for your RFP."
          : "Submitted a proposal for your RFP.",
        `rfp-proposal:${p.id}:${p.revision + 1}`,
      );
      return (await proposals(db, r, actor(req)))[0];
    });
    res.json({ proposal: result });
  });
  router.post("/:id/select", requireAdmin, async (req, res) => {
    const body = z
      .object({
        proposalId: uuid,
        expectedVersion: version,
        proposalRevision: version.optional(),
      })
      .strict()
      .parse(req.body);
    const result = await tx(async (db) => {
      const r = await getRfp(db, uuid.parse(req.params.id), actor(req), true);
      owner(r, actor(req));
      requireVersion(r.version, body.expectedVersion);
      if (!["open", "closed"].includes(r.status))
        throw new HttpError(
          409,
          "A company has already been selected or the RFP is still a draft.",
        );
      const {
        rows: [p],
      } = await db.query(
        "SELECT * FROM rfp_proposals WHERE id=$1 AND rfp_id=$2 AND submitted IS NOT NULL FOR UPDATE",
        [body.proposalId, r.id],
      );
      if (!p)
        throw new HttpError(400, "Choose a submitted proposal for this RFP.");
      if (
        body.proposalRevision !== undefined &&
        p.revision !== body.proposalRevision
      )
        throw new HttpError(
          409,
          "This proposal was revised. Refresh and review the latest version before choosing a company.",
        );
      await eligible(db, r, p.company_id);
      const {
        rows: [updated],
      } = await db.query(
        `UPDATE rfps SET status='selected',selected_proposal_id=$2,selected_company_id=$3,version=version+1,updated_by=$4,updated_at=now() WHERE id=$1 RETURNING *`,
        [r.id, p.id, p.company_id, req.auth!.userId],
      );
      await snapshot(db, updated, req.auth!.userId);
      for (const participant of (
        await db.query(
          "SELECT company_id FROM rfp_proposals WHERE rfp_id=$1 AND submitted IS NOT NULL",
          [r.id],
        )
      ).rows)
        await notification(
          db,
          participant.company_id,
          req,
          r,
          "rfp_selection",
          participant.company_id === p.company_id
            ? "Your company was selected. Agree the final contract before work starts."
            : "A company has been selected for this RFP.",
          `rfp-selection:${r.id}:${participant.company_id}`,
        );
      return presentRfp(
        db,
        { ...updated, company_details: r.company_details },
        req,
      );
    });
    res.json({ rfp: result });
  });
  router.post("/:id/files", requireAdmin, (req, res, next) =>
    upload(req, res, (error) => {
      if (error)
        return next(
          error instanceof multer.MulterError
            ? new HttpError(
                400,
                error.code === "LIMIT_FILE_SIZE"
                  ? "Files must be no larger than 90 MB."
                  : "Upload one file at a time.",
              )
            : error,
        );
      void (async () => {
        const file = req.file;
        if (!file) throw new HttpError(400, "Choose a file to upload.");
        let stored: { storage_backend: string; sha256: string } | undefined;
        let key = "";
        let committed = false;
        try {
          const purpose = z.enum(["brief", "proposal"]).parse(req.body.purpose);
          if (!file.size)
            throw new HttpError(400, "Empty files cannot be uploaded.");
          const mime = await sniff(file);
          const result = await tx(async (db) => {
            const r = await getRfp(
              db,
              uuid.parse(req.params.id),
              actor(req),
              true,
            );
            if (purpose === "brief") {
              owner(r, actor(req));
              if (r.status !== "draft")
                throw new HttpError(
                  409,
                  "Published RFP documents cannot be changed.",
                );
            } else {
              open(r);
              await eligible(db, r, actor(req));
            }
            await db.query(
              "SELECT pg_advisory_xact_lock(hashtextextended($1,1))",
              [actor(req)],
            );
            const {
              rows: [usage],
            } = await db.query(
              "SELECT COALESCE(sum(size),0)::text AS bytes,count(*)::int AS count FROM rfp_files WHERE company_id=$1",
              [actor(req)],
            );
            if (usage.count >= 500)
              throw new HttpError(
                413,
                "Remove unused RFP files before uploading more.",
              );
            await checkQuota(db, actor(req), file.size + Number(usage.bytes));
            const id = randomUUID();
            key = `rfps/${r.id}/${id}`;
            stored = await storeFile(key, file.path, mime);
            const {
              rows: [row],
            } = await db.query(
              "INSERT INTO rfp_files(id,rfp_id,company_id,author_id,purpose,original_name,storage_key,storage_backend,mime_type,size,sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *",
              [
                id,
                r.id,
                actor(req),
                req.auth!.userId,
                purpose,
                path
                  .basename(file.originalname)
                  .replace(/[\u0000-\u001f\u007f]/g, "")
                  .slice(0, 240) || "document",
                key,
                stored.storage_backend,
                mime,
                file.size,
                stored.sha256,
              ],
            );
            return cleanFile(row);
          });
          committed = true;
          res.status(201).json({ file: result });
        } finally {
          await fs.unlink(file.path).catch(() => {});
          if (stored && !committed)
            await deleteStored(stored.storage_backend, key).catch(() => {});
        }
      })().catch(next);
    }),
  );
  router.delete("/:id/files/:fileId", requireAdmin, async (req, res) => {
    const id = uuid.parse(req.params.fileId);
    const result = await tx(async (db) => {
      const r = await getRfp(db, uuid.parse(req.params.id), actor(req), true);
      const {
        rows: [file],
      } = await db.query(
        "SELECT * FROM rfp_files WHERE id=$1 AND rfp_id=$2 AND company_id=$3 FOR UPDATE",
        [id, r.id, actor(req)],
      );
      if (!file) throw new HttpError(404, "File not found.");
      const used = await db.query(
        `SELECT 1 FROM rfps WHERE id=$1 AND (brief->'fileIds') ? $2 UNION ALL SELECT 1 FROM rfp_proposals WHERE rfp_id=$1 AND ((draft->'fileIds') ? $2 OR (submitted->'fileIds') ? $2) UNION ALL SELECT 1 FROM rfp_proposal_versions v JOIN rfp_proposals p ON p.id=v.proposal_id WHERE p.rfp_id=$1 AND (v.proposal->'fileIds') ? $2 UNION ALL SELECT 1 FROM rfp_versions WHERE rfp_id=$1 AND (brief->'fileIds') ? $2 LIMIT 1`,
        [r.id, id],
      );
      if (used.rowCount)
        throw new HttpError(
          409,
          "This file is part of a saved record and cannot be deleted.",
        );
      await db.query("DELETE FROM rfp_files WHERE id=$1", [id]);
      await db.query(
        "INSERT INTO storage_deletions(storage_backend,storage_key) VALUES($1,$2) ON CONFLICT DO NOTHING",
        [file.storage_backend, file.storage_key],
      );
      return true;
    });
    res.json({ ok: result });
  });
  return router;
}
