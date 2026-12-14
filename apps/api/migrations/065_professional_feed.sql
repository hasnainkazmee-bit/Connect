-- Only the active handle resolves publicly. Reserve retired handles privately
-- for the original member. Generated handles have no initial waiting period.
CREATE TABLE member_usernames (
 username text PRIMARY KEY CHECK (username ~ '^[a-z][a-z0-9_]{2,29}$'),
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 active boolean NOT NULL DEFAULT true,
 chosen_at timestamptz
);
CREATE UNIQUE INDEX member_username_active ON member_usernames(user_id) WHERE active;

CREATE FUNCTION assign_member_username(person uuid, display_name text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
 base text := trim(both '_' from regexp_replace(lower(display_name),'[^a-z0-9]+','_','g'));
 candidate text;
BEGIN
 -- An email used as a display name must never become a public handle.
 IF display_name LIKE '%@%' OR base !~ '^[a-z].{2,}$' OR
    base IN ('admin','administrator','colabb','sunhub','support','team','moderator','official','help','security','system') THEN
  base := 'member';
 ELSE
  INSERT INTO member_usernames(username,user_id) VALUES(left(base,30),person) ON CONFLICT(username) DO NOTHING;
  IF FOUND THEN RETURN; END IF;
 END IF;
 LOOP
  candidate := left(base,23) || '_' || left(replace(gen_random_uuid()::text,'-',''),6);
  INSERT INTO member_usernames(username,user_id) VALUES(candidate,person) ON CONFLICT(username) DO NOTHING;
  EXIT WHEN FOUND;
 END LOOP;
END $$;
CREATE FUNCTION new_member_username() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM assign_member_username(NEW.id,NEW.name);
 RETURN NEW;
END $$;
CREATE TRIGGER allocate_member_username AFTER INSERT ON users FOR EACH ROW EXECUTE FUNCTION new_member_username();
DO $$ DECLARE person record; BEGIN
 FOR person IN SELECT id,name FROM users ORDER BY created_at,id LOOP
  PERFORM assign_member_username(person.id,person.name);
 END LOOP;
END $$;

CREATE OR REPLACE FUNCTION member_public_identity(person uuid, company uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE AS $$
 SELECT jsonb_strip_nulls(jsonb_build_object(
   'id', u.id, 'name', u.name,
   'username', CASE WHEN COALESCE(p.profile_public,true) THEN h.username END,
   'profile_url', CASE WHEN COALESCE(p.profile_public,true) THEN '/people/' || h.username END,
   'avatar_url', CASE WHEN COALESCE(p.profile_public,true) AND COALESCE(p.photo_public,true) THEN '/api/member-photos/' || a.id END,
   'title', CASE WHEN COALESCE(p.profile_public,true) AND m.profile_public AND c.profile_archived_at IS NULL THEN NULLIF(m.title,'') END
 ))
 FROM users u JOIN member_usernames h ON h.user_id=u.id AND h.active
 LEFT JOIN member_profiles p ON p.user_id=u.id
 LEFT JOIN member_photos a ON a.user_id=u.id
 LEFT JOIN memberships m ON m.user_id=u.id AND m.company_id=company
 LEFT JOIN companies c ON c.id=m.company_id WHERE u.id=person
$$;

-- NULL company is an explicitly personal identity. Projects, community activity
-- and job conversions still belong to a business.
ALTER TABLE network_posts ALTER COLUMN company_id DROP NOT NULL,
 ADD CONSTRAINT personal_post_scope CHECK (company_id IS NOT NULL OR
 (community_id IS NULL AND project_id IS NULL AND source_job_id IS NULL AND kind='post'));
CREATE UNIQUE INDEX personal_post_client ON network_posts(author_id,client_id) WHERE company_id IS NULL;
CREATE INDEX professional_posts ON network_posts(is_demo,sequence DESC) WHERE company_id IS NULL AND status='published';
ALTER TABLE network_files ALTER COLUMN company_id DROP NOT NULL,
 ADD CONSTRAINT personal_file_scope CHECK (company_id IS NOT NULL OR (community_id IS NULL AND purpose='post'));
CREATE UNIQUE INDEX personal_file_client ON network_files(owner_user_id,client_upload_id) WHERE company_id IS NULL;
ALTER TABLE network_drafts ALTER COLUMN company_id DROP NOT NULL,
 ADD CONSTRAINT personal_draft_scope CHECK (company_id IS NOT NULL OR community_id IS NULL);
ALTER TABLE network_comments ALTER COLUMN company_id DROP NOT NULL;
CREATE UNIQUE INDEX personal_comment_client ON network_comments(post_id,author_id,client_id) WHERE company_id IS NULL;
ALTER TABLE network_post_states DROP CONSTRAINT network_post_states_pkey;
ALTER TABLE network_post_states ALTER COLUMN company_id DROP NOT NULL,
 ADD CONSTRAINT network_post_states_identity UNIQUE NULLS NOT DISTINCT(post_id,user_id,company_id);

CREATE OR REPLACE FUNCTION network_can_read_post(pid uuid,uid uuid,demo boolean)
RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(
   SELECT 1 FROM network_posts p LEFT JOIN companies co ON co.id=p.company_id
   WHERE p.id=pid AND p.status='published' AND p.is_demo=demo
   AND (p.company_id IS NOT NULL OR p.author_id=uid OR NOT EXISTS(
     SELECT 1 FROM member_profiles mp WHERE mp.user_id=p.author_id AND NOT mp.profile_public))
   AND (co.profile_archived_at IS NULL OR EXISTS(
     SELECT 1 FROM memberships m WHERE m.company_id=co.id AND m.user_id=uid))
   AND (p.community_id IS NULL OR network_can_read_community(p.community_id,uid,demo))
   AND NOT EXISTS(SELECT 1 FROM network_posts origin WHERE origin.project_id=p.project_id AND origin.project_origin AND origin.status<>'published')
 )
$$;
