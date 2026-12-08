-- Follows continue to reference the directory company ID when a profile is claimed.
-- Recommendation exposure and feedback are personal to the user and active company.
CREATE TABLE network_recommendation_events (
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  id uuid NOT NULL,
  company_id uuid REFERENCES companies ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('impression','card_view','dismiss','follow','hide')),
  company_ids uuid[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id,id),
  CHECK (cardinality(company_ids) <= 8)
);
CREATE INDEX network_recommendation_history
  ON network_recommendation_events(user_id,company_id,created_at DESC);
