import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { PoolClient } from "pg";
import {
  AccessToken,
  RoomServiceClient,
  TrackSource,
} from "livekit-server-sdk";
import { pool, tx, HttpError } from "./db.js";
import { requireVerified, type Auth } from "./auth.js";
import {
  pilotCompanyIds,
  spaceCanManage,
  spaceCanPublish,
  safeSpacePin,
  SPACE_MAX_PARTICIPANTS,
  SPACE_MAX_SPEAKERS,
  SPACE_TOKEN_TTL_SECONDS,
} from "./spaces-policy.js";

type DB = Pick<PoolClient, "query">;
export function spacesConfigured() {
  return !!(
    process.env.LIVEKIT_INTERNAL_URL &&
    process.env.LIVEKIT_API_KEY &&
    process.env.LIVEKIT_API_SECRET
  );
}
export function spacesMedia() {
  if (!spacesConfigured())
    throw new HttpError(503, "Spaces audio is not available yet.");
  return new RoomServiceClient(
    process.env.LIVEKIT_INTERNAL_URL!,
    process.env.LIVEKIT_API_KEY!,
    process.env.LIVEKIT_API_SECRET!,
    { requestTimeout: 5, failover: false },
  );
}
export async function spaceEligible(auth: Auth | undefined, db: DB = pool) {
  const ids = pilotCompanyIds();
  if (!auth?.companyId || !ids.includes(auth.companyId)) return false;
  return !!(
    await db.query(
      `SELECT 1 FROM memberships m JOIN companies c ON c.id=m.company_id
    WHERE m.user_id=$1 AND m.company_id=$2 AND c.profile_archived_at IS NULL AND NOT c.is_demo AND c.listing_status='managed'`,
      [auth.userId, auth.companyId],
    )
  ).rowCount;
}
const id = z.string().uuid();
async function lockedSpace(db: DB, spaceId: string) {
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,64))", [
    spaceId,
  ]);
  const s = (
    await db.query(
      "SELECT s.* FROM spaces s JOIN companies c ON c.id=s.company_id WHERE s.id=$1 AND s.company_id=ANY($2::uuid[]) AND c.profile_archived_at IS NULL AND NOT c.is_demo AND c.listing_status='managed'",
      [spaceId, pilotCompanyIds()],
    )
  ).rows[0];
  if (!s) throw new HttpError(404, "Space not found.");
  return s;
}
async function participant(db: DB, spaceId: string, userId: string) {
  return (
    await db.query(
      "SELECT * FROM space_participants WHERE space_id=$1 AND user_id=$2",
      [spaceId, userId],
    )
  ).rows[0];
}
async function manager(db: DB, s: any, auth: Auth, hostOnly = false) {
  const p = await participant(db, s.id, auth.userId);
  if (hostOnly ? s.created_by !== auth.userId : !spaceCanManage(s, auth, p))
    throw new HttpError(403, "Only the host or a co-host can do this.");
}
function live(s: any) {
  if (s.status !== "live") throw new HttpError(409, "This Space is not live.");
}
async function audit(
  db: DB,
  s: any,
  actor: string,
  target: string | null,
  action: string,
) {
  await db.query(
    "INSERT INTO space_moderation_events(space_id,actor_id,target_id,action) VALUES($1,$2,$3,$4)",
    [s.id, actor, target, action],
  );
}
function permission(role: string) {
  const publish = spaceCanPublish(role);
  return {
    canSubscribe: true,
    canPublish: publish,
    canPublishSources: publish ? [TrackSource.MICROPHONE] : [],
    canPublishData: false,
    canUpdateMetadata: false,
  };
}
async function applyRole(s: any, p: any) {
  if (!p?.participant_sid || p.left_at || p.banned_at) return;
  await spacesMedia().updateParticipant(s.room_name, p.user_id, {
    permission: permission(p.role),
  });
}
async function startSpace(db: DB, s: any, auth: Auth) {
  await manager(db, s, auth, true);
  if (s.status === "live") return s;
  if (s.status !== "scheduled")
    throw new HttpError(409, "This Space has ended. Start a new one.");
  await db.query("SELECT pg_advisory_xact_lock(640064)");
  if (
    (await db.query("SELECT 1 FROM spaces WHERE status='live'")).rowCount! >= 4
  )
    throw new HttpError(
      409,
      "Four Spaces are already live. End one before starting another.",
    );
  let room;
  try {
    room = await spacesMedia().createRoom({
      name: s.room_name,
      maxParticipants: SPACE_MAX_PARTICIPANTS,
      emptyTimeout: 600,
      departureTimeout: 120,
      metadata: JSON.stringify({ spaceId: s.id }),
    });
  } catch {
    throw new HttpError(
      503,
      "Audio is temporarily unavailable. Your Space has been saved; try starting it again.",
    );
  }
  s = (
    await db.query(
      "UPDATE spaces SET status='live',room_sid=$2,started_at=now() WHERE id=$1 RETURNING *",
      [s.id, room.sid],
    )
  ).rows[0];
  await db.query(
    `INSERT INTO user_notifications(user_id,company_id,actor_user_id,event_key,type,category,title,text,url,source_kind,source_id)
    SELECT r.user_id,r.company_id,$2,'space-live:'||r.space_id,'space_live','social','A Space you saved is live',$3,'/network/spaces/'||r.space_id,'space',r.space_id
    FROM space_reminders r JOIN memberships m ON m.user_id=r.user_id AND m.company_id=r.company_id
    JOIN companies c ON c.id=m.company_id WHERE r.space_id=$1 AND r.company_id=ANY($4::uuid[]) AND c.profile_archived_at IS NULL
    ON CONFLICT(user_id,event_key) DO NOTHING`,
    [s.id, auth.userId, s.title, pilotCompanyIds()],
  );
  return s;
}
export async function spaceDetail(spaceId: string, auth: Auth) {
  const s = (
    await pool.query(
      `SELECT s.*,c.name AS company_name,COALESCE(c.username,c.slug) AS company_slug,
    u.name AS host_name,member_public_identity(u.id,c.id) AS host,
    EXISTS(SELECT 1 FROM space_reminders r WHERE r.space_id=s.id AND r.user_id=$2) AS reminded
    FROM spaces s JOIN companies c ON c.id=s.company_id JOIN users u ON u.id=s.created_by
    WHERE s.id=$1 AND s.company_id=ANY($3::uuid[]) AND c.profile_archived_at IS NULL AND NOT c.is_demo AND c.listing_status='managed'`,
      [spaceId, auth.userId, pilotCompanyIds()],
    )
  ).rows[0];
  if (!s) throw new HttpError(404, "Space not found.");
  const [people, questions] = await Promise.all([
    pool.query(
      `SELECT p.user_id,p.company_id,p.role,p.hand_raised_at,p.invited_at,p.left_at,p.banned_at,p.last_seen_at,
      member_public_identity(p.user_id,p.company_id) AS person,c.name AS company_name
      FROM space_participants p JOIN companies c ON c.id=p.company_id JOIN memberships m ON m.user_id=p.user_id AND m.company_id=p.company_id
      WHERE p.space_id=$1 AND p.company_id=ANY($2::uuid[]) AND c.profile_archived_at IS NULL AND NOT c.is_demo
      AND (p.user_id=$3 OR (p.banned_at IS NULL AND p.left_at IS NULL AND p.last_seen_at>now()-interval '60 seconds'))
      ORDER BY CASE p.role WHEN 'host' THEN 0 WHEN 'cohost' THEN 1 WHEN 'speaker' THEN 2 ELSE 3 END,p.joined_at`,
      [s.id, pilotCompanyIds(), auth.userId],
    ),
    pool.query(
      `SELECT q.id,q.user_id,q.body,q.answered_at,q.created_at,member_public_identity(q.user_id,q.company_id) AS person,c.name AS company_name
      FROM space_questions q JOIN companies c ON c.id=q.company_id WHERE space_id=$1 AND deleted_at IS NULL ORDER BY q.created_at DESC LIMIT 100`,
      [s.id],
    ),
  ]);
  const me = people.rows.find((p) => p.user_id === auth.userId);
  const { room_name, room_sid, ...result } = s;
  return {
    ...result,
    people: people.rows.filter((p) => !p.banned_at && !p.left_at),
    questions: questions.rows,
    me: me || null,
    can_manage: spaceCanManage(s, auth, me),
    is_host: s.created_by === auth.userId,
  };
}

export function spaceRoutes() {
  const r = Router();
  r.get("/access", async (req, res) =>
    res.json({
      enabled: await spaceEligible(req.auth),
      audio_ready: spacesConfigured(),
    }),
  );
  r.use(requireVerified, async (req, _res, next) => {
    if (!(await spaceEligible(req.auth)))
      throw new HttpError(404, "Page not found.");
    next();
  });
  r.get("/", async (req, res) => {
    const rows = await pool.query(
      `SELECT s.id,s.title,s.status,s.starts_at,s.started_at,s.company_id,s.created_by,c.name AS company_name,u.name AS host_name,
      member_public_identity(u.id,c.id) AS host,
      (SELECT count(*)::int FROM space_participants p WHERE p.space_id=s.id AND p.left_at IS NULL AND p.banned_at IS NULL AND p.last_seen_at>now()-interval '60 seconds') AS participant_count,
      COALESCE((SELECT jsonb_agg(speaker.person) FROM (
        SELECT member_public_identity(p.user_id,p.company_id) AS person
        FROM space_participants p JOIN memberships m ON m.user_id=p.user_id AND m.company_id=p.company_id
        JOIN companies pc ON pc.id=p.company_id
        WHERE p.space_id=s.id AND p.role IN ('host','cohost','speaker') AND p.left_at IS NULL AND p.banned_at IS NULL
        AND p.last_seen_at>now()-interval '60 seconds' AND p.company_id=ANY($1::uuid[])
        AND pc.profile_archived_at IS NULL AND NOT pc.is_demo AND pc.listing_status='managed'
        ORDER BY CASE p.role WHEN 'host' THEN 0 WHEN 'cohost' THEN 1 ELSE 2 END,p.joined_at LIMIT 3
      ) speaker),'[]'::jsonb) AS speakers,
      EXISTS(SELECT 1 FROM space_reminders r WHERE r.space_id=s.id AND r.user_id=$2) AS reminded
      FROM spaces s JOIN companies c ON c.id=s.company_id JOIN users u ON u.id=s.created_by
      WHERE s.company_id=ANY($1::uuid[]) AND c.profile_archived_at IS NULL AND NOT c.is_demo AND c.listing_status='managed' AND s.status IN ('live','scheduled')
      ORDER BY (s.status='live') DESC,s.starts_at LIMIT 50`,
      [pilotCompanyIds(), req.auth!.userId],
    );
    res.json({
      items: rows.rows,
      can_host: ["owner", "admin"].includes(req.auth!.role || ""),
      audio_ready: spacesConfigured(),
    });
  });
  r.post("/", async (req, res) => {
    if (!["owner", "admin"].includes(req.auth!.role || ""))
      throw new HttpError(403, "A company owner or admin can host a Space.");
    const input = z
      .object({
        title: z.string().trim().min(3).max(120),
        starts_at: z.string().datetime().optional(),
      })
      .parse(req.body);
    const when = input.starts_at ? new Date(input.starts_at) : new Date();
    if (
      input.starts_at &&
      (when.getTime() < Date.now() - 60000 ||
        when.getTime() > Date.now() + 90 * 86400000)
    )
      throw new HttpError(400, "Choose a time in the next 90 days.");
    const spaceId = randomUUID();
    const s = await tx(async (db) => {
      await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,65))", [
        req.auth!.companyId,
      ]);
      if (
        (
          await db.query(
            "SELECT 1 FROM spaces WHERE company_id=$1 AND status IN ('live','scheduled')",
            [req.auth!.companyId],
          )
        ).rowCount! >= 20
      )
        throw new HttpError(
          409,
          "Your company already has 20 upcoming or live Spaces.",
        );
      return (
        await db.query(
          "INSERT INTO spaces(id,company_id,created_by,title,starts_at,room_name) VALUES($1,$2,$3,$4,$5,$6) RETURNING id",
          [
            spaceId,
            req.auth!.companyId,
            req.auth!.userId,
            input.title,
            when,
            "colabb-space-" + spaceId,
          ],
        )
      ).rows[0];
    });
    res.status(201).json(s);
  });
  r.get("/:id", async (req, res) =>
    res.json(await spaceDetail(id.parse(req.params.id), req.auth!)),
  );
  r.post("/:id/start", async (req, res) => {
    await tx(async (db) =>
      startSpace(db, await lockedSpace(db, id.parse(req.params.id)), req.auth!),
    );
    res.json({ ok: true });
  });
  r.post("/:id/reminder", async (req, res) => {
    const on = z.object({ enabled: z.boolean() }).parse(req.body).enabled;
    await tx(async (db) => {
      const s = await lockedSpace(db, id.parse(req.params.id));
      if (s.status !== "scheduled")
        throw new HttpError(409, "This Space is no longer scheduled.");
      if (on)
        await db.query(
          "INSERT INTO space_reminders(space_id,user_id,company_id) VALUES($1,$2,$3) ON CONFLICT(space_id,user_id) DO UPDATE SET company_id=EXCLUDED.company_id",
          [s.id, req.auth!.userId, req.auth!.companyId],
        );
      else
        await db.query(
          "DELETE FROM space_reminders WHERE space_id=$1 AND user_id=$2",
          [s.id, req.auth!.userId],
        );
    });
    res.json({ ok: true });
  });
  r.post("/:id/join", async (req, res) => {
    const result = await tx(async (db) => {
      const a = req.auth!,
        s = await lockedSpace(db, id.parse(req.params.id));
      live(s);
      const old = await participant(db, s.id, a.userId);
      if (old?.banned_at)
        throw new HttpError(403, "You were removed from this Space.");
      const admission = randomUUID();
      await db.query(
        `INSERT INTO space_participants(space_id,user_id,company_id,role,session_hash,admission_id)
        VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(space_id,user_id) DO UPDATE SET company_id=EXCLUDED.company_id,
        session_hash=EXCLUDED.session_hash,admission_id=EXCLUDED.admission_id,participant_sid=NULL,
        role=CASE WHEN $4='host' THEN 'host' ELSE 'listener' END,
        joined_at=now(),last_seen_at=now(),left_at=NULL,hand_raised_at=NULL,invited_at=NULL`,
        [
          s.id,
          a.userId,
          a.companyId,
          s.created_by === a.userId ? "host" : "listener",
          a.tokenHash,
          admission,
        ],
      );
      const token = new AccessToken(
        process.env.LIVEKIT_API_KEY,
        process.env.LIVEKIT_API_SECRET,
        {
          identity: a.userId,
          name: a.name,
          ttl: SPACE_TOKEN_TTL_SECONDS,
          metadata: JSON.stringify({ admissionId: admission, spaceId: s.id }),
        },
      );
      token.addGrant({
        roomJoin: true,
        room: s.room_name,
        canSubscribe: true,
        canPublish: false,
        canPublishData: false,
        canUpdateOwnMetadata: false,
      });
      if (!spacesConfigured())
        throw new HttpError(503, "Spaces audio is not available yet.");
      return {
        token: await token.toJwt(),
        url: process.env.LIVEKIT_PUBLIC_URL || "/api/spaces-rtc",
        id: s.id,
        admission_id: admission,
      };
    });
    res.json(result);
  });
  r.post("/:id/ready", async (req, res) => {
    const admission = z
      .object({ admission_id: z.string().uuid() })
      .parse(req.body).admission_id;
    await tx(async (db) => {
      const s = await lockedSpace(db, id.parse(req.params.id));
      live(s);
      const p = await participant(db, s.id, req.auth!.userId);
      if (
        !p ||
        p.banned_at ||
        p.left_at ||
        p.admission_id !== admission ||
        p.session_hash !== req.auth!.tokenHash
      )
        throw new HttpError(403, "Join the Space again.");
      const livePerson = await spacesMedia().getParticipant(
        s.room_name,
        p.user_id,
      );
      if (JSON.parse(livePerson.metadata || "{}").admissionId !== admission)
        throw new HttpError(409, "Another device joined this Space.");
      await db.query(
        "UPDATE space_participants SET participant_sid=$3,last_seen_at=now() WHERE space_id=$1 AND user_id=$2",
        [s.id, p.user_id, livePerson.sid],
      );
      await spacesMedia().updateParticipant(s.room_name, p.user_id, {
        permission: permission(p.role),
      });
    });
    res.json({ ok: true });
  });
  r.post(
    "/:id/heartbeat",
    rateLimit({
      windowMs: 60000,
      limit: 12,
      keyGenerator: (req) => req.auth!.userId,
      standardHeaders: "draft-8",
      legacyHeaders: false,
    }),
    async (req, res) => {
      const admission = z
        .object({ admission_id: z.string().uuid() })
        .parse(req.body).admission_id;
      const changed = await pool.query(
        `UPDATE space_participants p SET last_seen_at=now() FROM spaces s
      WHERE s.id=p.space_id AND p.space_id=$1 AND p.user_id=$2 AND p.admission_id=$3 AND p.session_hash=$4
      AND s.status='live' AND p.left_at IS NULL AND p.banned_at IS NULL RETURNING p.role`,
        [
          id.parse(req.params.id),
          req.auth!.userId,
          admission,
          req.auth!.tokenHash,
        ],
      );
      if (!changed.rowCount)
        throw new HttpError(403, "Your connection to this Space has ended.");
      res.json({ ok: true, role: changed.rows[0].role });
    },
  );
  r.post("/:id/leave", async (req, res) => {
    const admission = z
      .object({ admission_id: z.string().uuid() })
      .parse(req.body).admission_id;
    const s = await tx(async (db) => {
      const s = await lockedSpace(db, id.parse(req.params.id));
      const p = (
        await db.query(
          "UPDATE space_participants SET left_at=now(),hand_raised_at=NULL,invited_at=NULL WHERE space_id=$1 AND user_id=$2 AND admission_id=$3 RETURNING *",
          [s.id, req.auth!.userId, admission],
        )
      ).rows[0];
      return p ? s : null;
    });
    if (s)
      await spacesMedia()
        .removeParticipant(s.room_name, req.auth!.userId)
        .catch(() => {});
    res.json({ ok: true });
  });
  r.post("/:id/decline-mic", async (req, res) => {
    await tx(async (db) => {
      const s = await lockedSpace(db, id.parse(req.params.id));
      live(s);
      const p = await participant(db, s.id, req.auth!.userId);
      if (!p || p.left_at || p.banned_at || p.role !== "listener")
        throw new HttpError(
          403,
          "Join as a listener to respond to an invitation.",
        );
      await db.query(
        "UPDATE space_participants SET invited_at=NULL,hand_raised_at=NULL WHERE space_id=$1 AND user_id=$2",
        [s.id, p.user_id],
      );
    });
    res.json({ ok: true });
  });
  r.post("/:id/hand", async (req, res) => {
    const raised = z.object({ raised: z.boolean() }).parse(req.body).raised;
    await tx(async (db) => {
      const s = await lockedSpace(db, id.parse(req.params.id));
      live(s);
      const p = await participant(db, s.id, req.auth!.userId);
      if (!p || p.banned_at || p.left_at || p.role !== "listener")
        throw new HttpError(403, "Join as a listener to request the mic.");
      await db.query(
        "UPDATE space_participants SET hand_raised_at=CASE WHEN $3 THEN COALESCE(hand_raised_at,now()) ELSE NULL END WHERE space_id=$1 AND user_id=$2",
        [s.id, p.user_id, raised],
      );
    });
    res.json({ ok: true });
  });
  r.post("/:id/accept-mic", async (req, res) => {
    await tx(async (db) => {
      const s = await lockedSpace(db, id.parse(req.params.id));
      live(s);
      const p = await participant(db, s.id, req.auth!.userId);
      if (
        !p ||
        p.banned_at ||
        p.left_at ||
        !p.invited_at ||
        Date.now() - new Date(p.invited_at).getTime() > 120000
      )
        throw new HttpError(
          409,
          "This invitation has expired. Request the mic again.",
        );
      if (
        (
          await db.query(
            "SELECT 1 FROM space_participants WHERE space_id=$1 AND role IN ('host','cohost','speaker') AND left_at IS NULL AND banned_at IS NULL AND last_seen_at>now()-interval '60 seconds'",
            [s.id],
          )
        ).rowCount! >= SPACE_MAX_SPEAKERS
      )
        throw new HttpError(
          409,
          "The stage is full. Please wait for a speaker to finish.",
        );
      p.role = "speaker";
      await applyRole(s, p);
      await db.query(
        "UPDATE space_participants SET role='speaker',invited_at=NULL,hand_raised_at=NULL WHERE space_id=$1 AND user_id=$2",
        [s.id, p.user_id],
      );
    });
    res.json({ ok: true });
  });
  r.post("/:id/participants/:userId", async (req, res) => {
    const action = z
      .enum(["invite", "dismiss", "audience", "cohost", "mute", "remove"])
      .parse(req.body?.action);
    await tx(async (db) => {
      const s = await lockedSpace(db, id.parse(req.params.id));
      live(s);
      await manager(db, s, req.auth!, action === "cohost");
      const target = id.parse(req.params.userId),
        p = await participant(db, s.id, target);
      if (!p || p.left_at || p.banned_at)
        throw new HttpError(404, "This person has left the Space.");
      if (target === s.created_by)
        throw new HttpError(403, "The host manages their own microphone.");
      if (p.role === "cohost" && req.auth!.userId !== s.created_by)
        throw new HttpError(403, "Only the host can manage a co-host.");
      if (action === "invite")
        await db.query(
          "UPDATE space_participants SET invited_at=now() WHERE space_id=$1 AND user_id=$2",
          [s.id, target],
        );
      if (action === "dismiss")
        await db.query(
          "UPDATE space_participants SET invited_at=NULL,hand_raised_at=NULL WHERE space_id=$1 AND user_id=$2",
          [s.id, target],
        );
      if (action === "audience" || action === "cohost") {
        if (action === "cohost" && p.role !== "speaker")
          throw new HttpError(409, "Invite them to speak first.");
        p.role = action === "cohost" ? "cohost" : "listener";
        await applyRole(s, p);
        await db.query(
          "UPDATE space_participants SET role=$3,invited_at=NULL,hand_raised_at=NULL WHERE space_id=$1 AND user_id=$2",
          [s.id, target, p.role],
        );
      }
      if (action === "mute") {
        const remote = await spacesMedia().getParticipant(s.room_name, target);
        for (const track of remote.tracks.filter(
          (t) => t.source === TrackSource.MICROPHONE,
        ))
          await spacesMedia().mutePublishedTrack(
            s.room_name,
            target,
            track.sid,
            true,
          );
      }
      if (action === "remove") {
        await db.query(
          "UPDATE space_participants SET banned_at=now(),left_at=now(),hand_raised_at=NULL,invited_at=NULL WHERE space_id=$1 AND user_id=$2",
          [s.id, target],
        );
        await spacesMedia()
          .removeParticipant(s.room_name, target)
          .catch(() => {});
      }
      await audit(db, s, req.auth!.userId, target, action);
    });
    res.json({ ok: true });
  });
  r.post("/:id/questions", async (req, res) => {
    const body = z
      .object({ body: z.string().trim().min(1).max(600) })
      .parse(req.body).body;
    await tx(async (db) => {
      const s = await lockedSpace(db, id.parse(req.params.id));
      live(s);
      const p = await participant(db, s.id, req.auth!.userId);
      if (!p || p.left_at || p.banned_at)
        throw new HttpError(403, "Join the Space to ask a question.");
      if (
        (
          await db.query(
            "SELECT 1 FROM space_questions WHERE user_id=$1 AND created_at>now()-interval '1 minute'",
            [p.user_id],
          )
        ).rowCount! >= 3
      )
        throw new HttpError(
          429,
          "Give others a turn. You can ask another question shortly.",
        );
      await db.query(
        "INSERT INTO space_questions(space_id,user_id,company_id,body) VALUES($1,$2,$3,$4)",
        [s.id, p.user_id, p.company_id, body],
      );
    });
    res.status(201).json({ ok: true });
  });
  r.post("/:id/questions/:questionId", async (req, res) => {
    const action = z.enum(["answer", "remove"]).parse(req.body?.action);
    await tx(async (db) => {
      const s = await lockedSpace(db, id.parse(req.params.id));
      await manager(db, s, req.auth!);
      await db.query(
        `UPDATE space_questions SET ${action === "answer" ? "answered_at" : "deleted_at"}=now() WHERE id=$1 AND space_id=$2`,
        [id.parse(req.params.questionId), s.id],
      );
    });
    res.json({ ok: true });
  });
  r.post("/:id/pin", async (req, res) => {
    const pin = z
      .object({ title: z.string().trim().max(100), path: z.string().max(250) })
      .parse(req.body);
    if (pin.path && (!pin.title || !safeSpacePin(pin.path)))
      throw new HttpError(
        400,
        "Choose a Colabb post, project, job, RFP or company link.",
      );
    await tx(async (db) => {
      const s = await lockedSpace(db, id.parse(req.params.id));
      await manager(db, s, req.auth!);
      await db.query(
        "UPDATE spaces SET pinned_title=$2,pinned_path=$3 WHERE id=$1",
        [s.id, pin.title, pin.path],
      );
    });
    res.json({ ok: true });
  });
  r.post("/:id/end", async (req, res) => {
    const s = await tx(async (db) => {
      const s = await lockedSpace(db, id.parse(req.params.id));
      await manager(db, s, req.auth!, true);
      if (s.status === "ended" || s.status === "cancelled") return s;
      await db.query(
        "UPDATE spaces SET status=CASE WHEN status='scheduled' THEN 'cancelled' ELSE 'ended' END,ended_at=now() WHERE id=$1",
        [s.id],
      );
      await db.query(
        "UPDATE space_participants SET left_at=COALESCE(left_at,now()),hand_raised_at=NULL,invited_at=NULL WHERE space_id=$1",
        [s.id],
      );
      await audit(db, s, req.auth!.userId, null, "end");
      return s;
    });
    await spacesMedia()
      .deleteRoom(s.room_name)
      .catch(() => {});
    res.json({ ok: true });
  });
  return r;
}

// The same admission check protects the signaling proxy and reconciliation.
// Self-hosted LiveKit does not revoke old JWTs. Keeping its signaling private
// lets Colabb reject revoked admissions before a reused JWT reaches LiveKit.
export async function validSpaceAdmission(
  roomName: string,
  userId: string,
  admission: string,
) {
  if (!pilotCompanyIds().length) return null;
  return (
    (
      await pool.query(
        `SELECT p.*,s.status,s.room_name FROM space_participants p JOIN spaces s ON s.id=p.space_id
    JOIN memberships m ON m.user_id=p.user_id AND m.company_id=p.company_id JOIN companies c ON c.id=p.company_id
    JOIN companies host_company ON host_company.id=s.company_id
    JOIN sessions session ON session.token_hash=p.session_hash AND session.user_id=p.user_id AND session.company_id=p.company_id
    WHERE s.room_name=$1 AND p.user_id=$2 AND p.admission_id::text=$3 AND s.status='live'
    AND p.company_id=ANY($4::uuid[]) AND s.company_id=ANY($4::uuid[]) AND session.expires_at>now()
    AND c.profile_archived_at IS NULL AND c.listing_status='managed' AND NOT c.is_demo
    AND host_company.profile_archived_at IS NULL AND host_company.listing_status='managed' AND NOT host_company.is_demo
    AND p.banned_at IS NULL AND p.left_at IS NULL`,
        [roomName, userId, admission, pilotCompanyIds()],
      )
    ).rows[0] || null
  );
}
let reconciling = false;
export async function reconcileSpaces() {
  if (reconciling || !spacesConfigured()) return;
  reconciling = true;
  try {
    const dbSpaces = (
      await pool.query(
        "SELECT * FROM spaces WHERE status='live' OR (ended_at>now()-interval '10 minutes')",
      )
    ).rows;
    for (const s of dbSpaces) {
      if (s.status !== "live" || !pilotCompanyIds().includes(s.company_id)) {
        await spacesMedia()
          .deleteRoom(s.room_name)
          .catch(() => {});
        if (s.status === "live")
          await pool.query(
            "UPDATE spaces SET status='ended',ended_at=now() WHERE id=$1",
            [s.id],
          );
        continue;
      }
      const rooms = await spacesMedia().listRooms([s.room_name]);
      if (!rooms.length) {
        await pool.query(
          "UPDATE spaces SET status='ended',ended_at=now() WHERE id=$1 AND status='live'",
          [s.id],
        );
        continue;
      }
      const people = await spacesMedia().listParticipants(s.room_name);
      await pool.query(
        `UPDATE space_participants SET left_at=now(),hand_raised_at=NULL,invited_at=NULL
         WHERE space_id=$1 AND left_at IS NULL AND last_seen_at<now()-interval '60 seconds'
         AND NOT (user_id=ANY($2::uuid[]))`,
        [s.id, people.map((p) => p.identity)],
      );
      for (const person of people) {
        let admission = "";
        try {
          admission = JSON.parse(person.metadata || "{}").admissionId || "";
        } catch {}
        const p = await validSpaceAdmission(
          s.room_name,
          person.identity,
          admission,
        );
        if (!p) {
          await spacesMedia()
            .removeParticipant(s.room_name, person.identity)
            .catch(() => {});
          continue;
        }
        if (
          person.permission?.canPublish !== spaceCanPublish(p.role) ||
          person.permission?.canPublishData
        )
          await spacesMedia().updateParticipant(s.room_name, person.identity, {
            permission: permission(p.role),
          });
        await pool.query(
          "UPDATE space_participants SET last_seen_at=now(),participant_sid=$3 WHERE space_id=$1 AND user_id=$2 AND admission_id=$4",
          [s.id, p.user_id, person.sid, admission],
        );
      }
    }
  } finally {
    reconciling = false;
  }
}
