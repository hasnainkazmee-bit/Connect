-- Personal profiles are opt-in. Company access roles are never profile fields.
CREATE TABLE member_profiles (
 user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 bio text NOT NULL DEFAULT '' CHECK (length(bio) <= 1500),
 linkedin_url text NOT NULL DEFAULT '' CHECK (length(linkedin_url) <= 300),
 profile_public boolean NOT NULL DEFAULT false,
 photo_public boolean NOT NULL DEFAULT false,
 bio_public boolean NOT NULL DEFAULT false,
 linkedin_public boolean NOT NULL DEFAULT false,
 version integer NOT NULL DEFAULT 1,
 updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE memberships ADD COLUMN profile_public boolean NOT NULL DEFAULT false;
CREATE TABLE member_photos (
 id uuid PRIMARY KEY,
 user_id uuid NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
 storage_key text NOT NULL UNIQUE,
 storage_backend text NOT NULL CHECK (storage_backend IN ('local','s3')),
 size integer NOT NULL CHECK (size > 0 AND size <= 2097152),
 sha256 text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE FUNCTION queue_member_photo_cleanup() RETURNS trigger LANGUAGE plpgsql AS $$
 BEGIN
   INSERT INTO storage_deletions(storage_backend,storage_key) VALUES(OLD.storage_backend,OLD.storage_key) ON CONFLICT DO NOTHING;
   RETURN OLD;
 END
$$;
CREATE TRIGGER member_photo_cleanup AFTER DELETE ON member_photos
FOR EACH ROW EXECUTE FUNCTION queue_member_photo_cleanup();

-- A single projection keeps public posts, comments, and profile links consistent.
-- It deliberately excludes email, access roles, and hidden profile details.
CREATE FUNCTION member_public_identity(person uuid, company uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE AS $$
 SELECT jsonb_strip_nulls(jsonb_build_object(
   'id', u.id, 'name', u.name,
   'profile_url', CASE WHEN p.profile_public THEN '/people/' || u.id END,
   'avatar_url', CASE WHEN p.profile_public AND p.photo_public THEN '/api/member-photos/' || a.id END,
   'title', CASE WHEN p.profile_public AND m.profile_public AND c.profile_archived_at IS NULL THEN NULLIF(m.title,'') END
 ))
 FROM users u LEFT JOIN member_profiles p ON p.user_id=u.id
 LEFT JOIN member_photos a ON a.user_id=u.id
 LEFT JOIN memberships m ON m.user_id=u.id AND m.company_id=company
 LEFT JOIN companies c ON c.id=m.company_id
 WHERE u.id=person
$$;
