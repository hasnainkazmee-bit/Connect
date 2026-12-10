-- An untouched profile is public. Saved privacy choices remain authoritative.
-- Version advances only when the member saves their profile, so absent/version-1
-- rows are the old defaults, not a member's explicit "Only me" selection.
ALTER TABLE member_profiles ALTER COLUMN profile_public SET DEFAULT true;
ALTER TABLE member_profiles ALTER COLUMN photo_public SET DEFAULT true;
ALTER TABLE member_profiles ALTER COLUMN bio_public SET DEFAULT true;
ALTER TABLE member_profiles ALTER COLUMN linkedin_public SET DEFAULT true;
ALTER TABLE memberships ALTER COLUMN profile_public SET DEFAULT true;
UPDATE memberships m SET profile_public=true
WHERE NOT EXISTS (SELECT 1 FROM member_profiles p WHERE p.user_id=m.user_id AND p.version>1);
UPDATE member_profiles SET profile_public=true,photo_public=true,bio_public=true,linkedin_public=true
WHERE version=1;

CREATE OR REPLACE FUNCTION member_public_identity(person uuid, company uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE AS $$
 SELECT jsonb_strip_nulls(jsonb_build_object(
   'id', u.id, 'name', u.name,
   'profile_url', CASE WHEN COALESCE(p.profile_public,true) THEN '/people/' || u.id END,
   'avatar_url', CASE WHEN COALESCE(p.profile_public,true) AND COALESCE(p.photo_public,true) THEN '/api/member-photos/' || a.id END,
   'title', CASE WHEN COALESCE(p.profile_public,true) AND m.profile_public AND c.profile_archived_at IS NULL THEN NULLIF(m.title,'') END
 ))
 FROM users u LEFT JOIN member_profiles p ON p.user_id=u.id
 LEFT JOIN member_photos a ON a.user_id=u.id
 LEFT JOIN memberships m ON m.user_id=u.id AND m.company_id=company
 LEFT JOIN companies c ON c.id=m.company_id
 WHERE u.id=person
$$;
