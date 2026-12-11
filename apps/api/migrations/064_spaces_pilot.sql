-- Spaces is a closed company pilot. Eligibility is configured by exact company
-- IDs on the server; no company name, email domain or client flag grants access.
CREATE TABLE spaces (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 company_id uuid NOT NULL REFERENCES companies ON DELETE CASCADE,
 created_by uuid NOT NULL REFERENCES users,
 title text NOT NULL CHECK(length(title) BETWEEN 3 AND 120),
 status text NOT NULL DEFAULT 'scheduled' CHECK(status IN ('scheduled','live','ended','cancelled')),
 starts_at timestamptz NOT NULL DEFAULT now(),
 started_at timestamptz, ended_at timestamptz,
 room_name text NOT NULL UNIQUE, room_sid text,
 pinned_title text NOT NULL DEFAULT '', pinned_path text NOT NULL DEFAULT '',
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX spaces_upcoming ON spaces(status,starts_at);
CREATE TABLE space_participants (
 space_id uuid NOT NULL REFERENCES spaces ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
 company_id uuid NOT NULL REFERENCES companies ON DELETE CASCADE,
 role text NOT NULL DEFAULT 'listener' CHECK(role IN ('host','cohost','speaker','listener')),
 session_hash text NOT NULL,
 admission_id uuid NOT NULL DEFAULT gen_random_uuid(),
 participant_sid text,
 hand_raised_at timestamptz, invited_at timestamptz,
 joined_at timestamptz NOT NULL DEFAULT now(), last_seen_at timestamptz NOT NULL DEFAULT now(),
 left_at timestamptz, banned_at timestamptz,
 PRIMARY KEY(space_id,user_id)
);
CREATE TABLE space_questions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), space_id uuid NOT NULL REFERENCES spaces ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
 company_id uuid NOT NULL REFERENCES companies ON DELETE CASCADE,
 body text NOT NULL CHECK(length(body) BETWEEN 1 AND 600),
 answered_at timestamptz, deleted_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX space_questions_room ON space_questions(space_id,created_at);
CREATE TABLE space_reminders (
 space_id uuid NOT NULL REFERENCES spaces ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
 company_id uuid NOT NULL REFERENCES companies ON DELETE CASCADE,
 PRIMARY KEY(space_id,user_id)
);
CREATE TABLE space_moderation_events (
 id bigserial PRIMARY KEY, space_id uuid NOT NULL REFERENCES spaces ON DELETE CASCADE,
 actor_id uuid REFERENCES users ON DELETE SET NULL, target_id uuid REFERENCES users ON DELETE SET NULL,
 action text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
