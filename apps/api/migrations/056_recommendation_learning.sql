-- Record the category actually seen, so later visits can rotate useful partners.
-- Older clients may omit it; those events retain their existing cooldown behavior.
ALTER TABLE network_recommendation_events ADD COLUMN theme text
  CHECK (theme IN ('battery','module','inverter','suppliers','installers','engineers','developers','services'));

-- Read only recent, two-sided conversation metadata for the active company.
CREATE INDEX IF NOT EXISTS connections_company_a_status ON connections(company_a,status);
CREATE INDEX IF NOT EXISTS connections_company_b_status ON connections(company_b,status);
CREATE INDEX IF NOT EXISTS messages_company_recent ON messages(connection_id,sender_company_id,created_at DESC);
CREATE INDEX IF NOT EXISTS job_messages_sender_recent ON job_messages(sender_company_id,created_at DESC);
CREATE INDEX IF NOT EXISTS rfp_proposals_company_submitted ON rfp_proposals(company_id,submitted_at DESC)
  WHERE submitted_at IS NOT NULL;
