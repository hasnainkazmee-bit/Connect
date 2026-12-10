ALTER TABLE projects ADD COLUMN start_date date;
ALTER TABLE projects ADD COLUMN end_date date;
ALTER TABLE projects ADD COLUMN media_format text NOT NULL DEFAULT '4:5' CHECK (media_format IN ('4:5','1:1'));
ALTER TABLE projects ADD CONSTRAINT project_dates_order CHECK (end_date IS NULL OR start_date IS NULL OR end_date>=start_date);
-- Every progress entry is a real post with its own comments, media and permissions.
ALTER TABLE network_posts ADD COLUMN project_id uuid REFERENCES projects(id) ON DELETE CASCADE;
ALTER TABLE network_posts ADD COLUMN project_origin boolean NOT NULL DEFAULT false;
ALTER TABLE network_posts ADD CONSTRAINT project_posts_are_public_company_posts CHECK (project_id IS NULL OR community_id IS NULL);
CREATE UNIQUE INDEX project_origin_post ON network_posts(project_id) WHERE project_origin;
CREATE INDEX project_progress_posts ON network_posts(project_id,sequence DESC) WHERE status='published';

-- Moderating an original project brief also withdraws its progress and media.
CREATE OR REPLACE FUNCTION network_can_read_post(pid uuid,uid uuid,demo boolean)
RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(
   SELECT 1 FROM network_posts p JOIN companies co ON co.id=p.company_id
   WHERE p.id=pid AND p.status='published' AND p.is_demo=demo
   AND (co.profile_archived_at IS NULL OR EXISTS(
     SELECT 1 FROM memberships m WHERE m.company_id=co.id AND m.user_id=uid))
   AND (p.community_id IS NULL OR network_can_read_community(p.community_id,uid,demo))
   AND NOT EXISTS(SELECT 1 FROM network_posts origin WHERE origin.project_id=p.project_id AND origin.project_origin AND origin.status<>'published')
 )
$$;
