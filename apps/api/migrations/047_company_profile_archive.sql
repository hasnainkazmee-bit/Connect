-- Keep the company identity and all linked records while removing its public presence.
ALTER TABLE companies ADD COLUMN profile_archived_at timestamptz;

-- A member may still retrieve their company's historical records. Other
-- members cannot see its old public posts, files, or notifications.
CREATE OR REPLACE FUNCTION network_can_read_community(cid uuid,uid uuid,demo boolean)
RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(
   SELECT 1 FROM network_communities c JOIN companies host ON host.id=c.owner_company_id
   WHERE c.id=cid AND c.is_demo=demo
   AND (host.profile_archived_at IS NULL OR EXISTS(
     SELECT 1 FROM memberships m WHERE m.company_id=host.id AND m.user_id=uid))
   AND (c.visibility='public' OR EXISTS(
     SELECT 1 FROM memberships m WHERE m.company_id=c.owner_company_id AND m.user_id=uid AND m.role IN ('owner','admin'))
     OR EXISTS(SELECT 1 FROM network_members m WHERE m.community_id=c.id AND m.user_id=uid AND m.status='joined'))
 )
$$;

CREATE OR REPLACE FUNCTION network_can_read_post(pid uuid,uid uuid,demo boolean)
RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(
   SELECT 1 FROM network_posts p JOIN companies co ON co.id=p.company_id
   WHERE p.id=pid AND p.status='published' AND p.is_demo=demo
   AND (co.profile_archived_at IS NULL OR EXISTS(
     SELECT 1 FROM memberships m WHERE m.company_id=co.id AND m.user_id=uid))
   AND (p.community_id IS NULL OR network_can_read_community(p.community_id,uid,demo))
 )
$$;
