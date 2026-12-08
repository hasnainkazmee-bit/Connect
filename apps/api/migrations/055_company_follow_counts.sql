-- The reverse index already supports follower counts. This index supports a
-- company's unique outgoing follows across current team members.
CREATE INDEX IF NOT EXISTS network_follows_company_target
  ON network_follows(company_id,followed_company_id);
