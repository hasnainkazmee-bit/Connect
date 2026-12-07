ALTER TABLE team_invites ADD COLUMN invited_by uuid REFERENCES users ON DELETE SET NULL;
ALTER TABLE email_outbox ADD COLUMN team_invite_id uuid REFERENCES team_invites(id) ON DELETE CASCADE;
CREATE INDEX email_outbox_team_invite ON email_outbox(team_invite_id) WHERE team_invite_id IS NOT NULL;

CREATE TABLE team_join_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','declined','cancelled')),
  message text NOT NULL DEFAULT '' CHECK (length(message)<=500),
  reviewed_by uuid REFERENCES users ON DELETE SET NULL,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX team_join_requests_pending ON team_join_requests(company_id,user_id) WHERE status='pending';
CREATE INDEX team_join_requests_user ON team_join_requests(user_id,created_at DESC);
CREATE INDEX team_join_requests_company ON team_join_requests(company_id,status,created_at);
