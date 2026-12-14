import { Router } from "express";
import multer from "multer";
import sharp from "sharp";
import { randomUUID } from "node:crypto";
import { fileTypeFromBuffer } from "file-type";
import { z } from "zod";
import { pool, tx, HttpError } from "./db.js";
import { requireAuth, requireVerified } from "./auth.js";
import { storeBuffer, sendStored, deferDelete } from "./storage.js";
import type {
  EditableMemberProfile,
  PublicMemberProfile,
} from "./shared/member-profile.js";

const uuid = z.string().uuid();
const linkedin = z
  .string()
  .trim()
  .max(300)
  .transform((value, ctx) => {
    if (!value) return "";
    try {
      const url = new URL(
        /^https?:\/\//i.test(value) ? value : `https://${value}`,
      );
      if (
        !["https:", "http:"].includes(url.protocol) ||
        !/^(?:(?:www|[a-z]{2})\.)?linkedin\.com$/.test(
          url.hostname.toLowerCase(),
        ) ||
        url.username ||
        url.password ||
        url.port ||
        !/^\/in\/[a-zA-Z0-9_%.-]+\/?$/.test(url.pathname)
      )
        throw Error();
      const normalized = `https://www.linkedin.com${url.pathname.replace(/\/$/, "")}`;
      if (normalized.length > 300) throw Error();
      return normalized;
    } catch {
      ctx.addIssue({
        code: "custom",
        message:
          "Use your LinkedIn profile link, such as https://www.linkedin.com/in/your-name.",
      });
      return z.NEVER;
    }
  });
const input = z
  .object({
    username: z.string().trim().toLowerCase()
      .regex(/^[a-z][a-z0-9_]{2,29}$/, "Use 3–30 letters, numbers or underscores, starting with a letter.")
      .refine(value => !/^(admin|administrator|colabb|sunhub|support|team|moderator|official|help|security|system)$/.test(value), "Choose a different username.")
      .optional(),
    bio: z.string().trim().max(1500),
    linkedin_url: linkedin,
    profile_public: z.boolean(),
    photo_public: z.boolean(),
    bio_public: z.boolean(),
    linkedin_public: z.boolean(),
    version: z.number().int().min(1),
    photo_action: z.enum(["keep", "replace", "remove"]).default("keep"),
    companies: z
      .array(
        z
          .object({
            company_id: uuid,
            title: z.string().trim().max(120),
            profile_public: z.boolean(),
          })
          .strict(),
      )
      .max(100),
  })
  .strict();

async function ownProfile(user: string): Promise<EditableMemberProfile> {
  const { rows } = await pool.query(
    `SELECT u.id,u.name,h.username,
    CASE WHEN h.chosen_at + interval '720 hours' > now()
      THEN h.chosen_at + interval '720 hours' END AS username_change_available_at,
    COALESCE(p.bio,'') AS bio,COALESCE(p.linkedin_url,'') AS linkedin_url,
    COALESCE(p.profile_public,true) AS profile_public,COALESCE(p.photo_public,true) AS photo_public,
    COALESCE(p.bio_public,true) AS bio_public,COALESCE(p.linkedin_public,true) AS linkedin_public,
    COALESCE(p.version,1) AS version,CASE WHEN a.id IS NOT NULL THEN '/api/member-photos/'||a.id END AS photo_url
    FROM users u JOIN member_usernames h ON h.user_id=u.id AND h.active LEFT JOIN member_profiles p ON p.user_id=u.id LEFT JOIN member_photos a ON a.user_id=u.id WHERE u.id=$1`,
    [user],
  );
  if (!rows[0]) throw new HttpError(404, "Profile not found.");
  const companies = await pool.query(
    `SELECT c.id AS company_id,c.name,c.username,c.slug,c.logo_url,m.title,m.profile_public
    FROM memberships m JOIN companies c ON c.id=m.company_id WHERE m.user_id=$1 AND c.profile_archived_at IS NULL ORDER BY c.name,c.id`,
    [user],
  );
  return { ...rows[0], companies: companies.rows };
}

export async function publicMemberProfile(
  id: string,
): Promise<PublicMemberProfile | null> {
  const byId = uuid.safeParse(id).success;
  if (!byId && !/^[a-z][a-z0-9_]{2,29}$/i.test(id)) return null;
  // One statement gives every surface one consistent snapshot of privacy settings.
  const { rows } = await pool.query(
    `SELECT member_public_identity(u.id) || jsonb_strip_nulls(jsonb_build_object(
    'bio',CASE WHEN p.bio_public THEN NULLIF(p.bio,'') END,
    'linkedin_url',CASE WHEN p.linkedin_public THEN NULLIF(p.linkedin_url,'') END,
    'companies',COALESCE((SELECT jsonb_agg(jsonb_build_object('company_id',c.id,'name',c.name,'username',c.username,'slug',c.slug,'logo_url',c.logo_url,'title',m.title) ORDER BY c.name,c.id)
      FROM memberships m JOIN companies c ON c.id=m.company_id WHERE m.user_id=u.id AND m.profile_public AND c.profile_archived_at IS NULL),'[]'::jsonb)
    )) AS profile FROM users u LEFT JOIN member_profiles p ON p.user_id=u.id WHERE u.id=${byId ? '$1::uuid' : '(SELECT user_id FROM member_usernames WHERE active AND username=lower($1))'} AND COALESCE(p.profile_public,true)`,
    [id],
  );
  return rows[0]?.profile ?? null;
}

export function memberProfileRoutes() {
  const router = Router();
  router.get("/account/profile", requireAuth, async (req, res) => {
    res.json({ profile: await ownProfile(req.auth!.userId) });
  });
  router.put(
    "/account/profile",
    requireVerified,
    multer({
      storage: multer.memoryStorage(),
      limits: {
        fileSize: 10 * 1024 * 1024,
        files: 1,
        fields: 1,
        parts: 2,
        fieldSize: 32768,
      },
    }).single("file"),
    async (req, res) => {
      let body = req.body;
      if (req.is("multipart/form-data")) {
        try {
          body = JSON.parse(req.body?.profile);
        } catch {
          throw new HttpError(
            400,
            "Profile details are missing. Please try again.",
          );
        }
      }
      const b = input.parse(body),
        user = req.auth!.userId;
      if (
        new Set(b.companies.map((c) => c.company_id)).size !==
        b.companies.length
      )
        throw new HttpError(400, "Each company can appear only once.");
      if (!!req.file !== (b.photo_action === "replace"))
        throw new HttpError(400, "Choose a profile photo to upload.");
      let image: Buffer | undefined;
      if (req.file) {
        const type = await fileTypeFromBuffer(req.file.buffer);
        if (
          !type ||
          !["image/jpeg", "image/png", "image/webp"].includes(type.mime)
        )
          throw new HttpError(
            400,
            "Use a JPG, PNG, or WebP photo, up to 10 MB.",
          );
        try {
          const source = sharp(req.file.buffer, {
            limitInputPixels: 25_000_000,
            failOn: "error",
          });
          if ((await source.metadata()).pages! > 1)
            throw Error("Animated image");
          image = await source
            .rotate()
            .resize(512, 512, { fit: "cover" })
            .webp({ quality: 85 })
            .toBuffer();
        } catch {
          throw new HttpError(
            400,
            "This photo could not be read. Choose a still JPG, PNG, or WebP image under 25 megapixels.",
          );
        }
      }
      const photoId = randomUUID(),
        key = `member-photos/${photoId}.webp`;
      let storedBackend: string | undefined;
      try {
        await tx(async (db) => {
          await db.query(
            "INSERT INTO member_profiles(user_id) VALUES($1) ON CONFLICT DO NOTHING",
            [user],
          );
          const current = (
            await db.query(
              "SELECT version FROM member_profiles WHERE user_id=$1 FOR UPDATE",
              [user],
            )
          ).rows[0];
          if (current.version !== b.version)
            throw new HttpError(
              409,
              "Your profile changed in another window. Reload it before saving.",
            );
          if (b.username) {
            // The profile row lock above serializes edits, including first-time
            // claims. Saving other fields must never restart the 30-day clock.
            const handle = (await db.query(
              `SELECT username, chosen_at + interval '720 hours' > now() AS locked
               FROM member_usernames WHERE user_id=$1 AND active FOR UPDATE`,
              [user],
            )).rows[0];
            if (handle.username !== b.username) {
              if (handle.locked)
                throw new HttpError(409, "You can change your username once every 30 days.");
              await db.query("UPDATE member_usernames SET active=false WHERE user_id=$1 AND active", [user]);
              const claim = await db.query(
                `INSERT INTO member_usernames(username,user_id,chosen_at) VALUES($1,$2,now())
                 ON CONFLICT(username) DO UPDATE SET active=true,chosen_at=now()
                 WHERE member_usernames.user_id=EXCLUDED.user_id RETURNING username`,
                [b.username, user],
              );
              if (!claim.rowCount) throw new HttpError(409, "That username is taken. Try another.");
            }
          }
          for (const company of b.companies) {
            const member = await db.query(
              `UPDATE memberships m SET title=$1,profile_public=$2 FROM companies c
              WHERE m.user_id=$3 AND m.company_id=$4 AND c.id=m.company_id AND c.profile_archived_at IS NULL RETURNING m.user_id`,
              [company.title, company.profile_public, user, company.company_id],
            );
            if (!member.rowCount)
              throw new HttpError(
                409,
                "Your company membership changed. Reload your profile before saving.",
              );
          }
          if (b.photo_action !== "keep") {
            await db.query("DELETE FROM member_photos WHERE user_id=$1", [
              user,
            ]);
          }
          if (image) {
            // Queue cleanup even if an interrupted write reached the storage backend.
            storedBackend =
              process.env.STORAGE_BACKEND === "s3" ? "s3" : "local";
            const stored = await storeBuffer(key, image, "image/webp");
            await db.query(
              "INSERT INTO member_photos(id,user_id,storage_key,storage_backend,size,sha256) VALUES($1,$2,$3,$4,$5,$6)",
              [
                photoId,
                user,
                key,
                stored.storage_backend,
                image.length,
                stored.sha256,
              ],
            );
          }
          await db.query(
            `UPDATE member_profiles SET bio=$1,linkedin_url=$2,profile_public=$3,photo_public=$4,
            bio_public=$5,linkedin_public=$6,version=version+1,updated_at=now() WHERE user_id=$7`,
            [
              b.bio,
              b.linkedin_url,
              b.profile_public,
              b.photo_public,
              b.bio_public,
              b.linkedin_public,
              user,
            ],
          );
        });
      } catch (error) {
        if (storedBackend) await deferDelete(storedBackend, key);
        throw error;
      }
      res.json({ profile: await ownProfile(user) });
    },
  );
  router.get("/people/:id", async (req, res) => {
    const profile = await publicMemberProfile(String(req.params.id));
    if (!profile) throw new HttpError(404, "This profile isn’t public.");
    res.json({ profile });
  });
  router.get("/member-photos/:id", async (req, res) => {
    const parsed = uuid.safeParse(req.params.id);
    if (!parsed.success) throw new HttpError(404, "Photo not found.");
    const photo = (
      await pool.query(
        `SELECT a.storage_key,a.storage_backend FROM member_photos a
      JOIN member_profiles p ON p.user_id=a.user_id WHERE a.id=$1 AND (a.user_id=$2 OR (p.profile_public AND p.photo_public))`,
        [parsed.data, req.auth?.userId ?? null],
      )
    ).rows[0];
    if (!photo) throw new HttpError(404, "Photo not found.");
    res.set({
      "Cache-Control": "private, no-store",
      "CDN-Cache-Control": "no-store",
      "Cloudflare-CDN-Cache-Control": "no-store",
    });
    res.vary("Cookie");
    res.type("image/webp");
    await sendStored(req, res, photo.storage_backend, photo.storage_key);
  });
  return router;
}
