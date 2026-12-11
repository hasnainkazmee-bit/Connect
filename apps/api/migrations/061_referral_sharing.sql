ALTER TABLE company_referrals
  ADD COLUMN source text NOT NULL DEFAULT 'email' CHECK(source IN ('email','link')),
  ADD COLUMN inviter_name text NOT NULL DEFAULT '';
UPDATE company_referrals r SET inviter_name=u.name FROM users u WHERE u.id=r.invited_by;
CREATE TABLE company_referral_links (
  company_id uuid NOT NULL REFERENCES companies ON DELETE CASCADE,
  invited_by uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  code text NOT NULL UNIQUE CHECK(code ~ '^[a-f0-9]{24}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(company_id,invited_by)
);
CREATE INDEX network_recommendation_targets ON network_recommendation_events USING gin(company_ids);
CREATE TABLE company_referral_email_suppressions (
  email text PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO company_referral_email_suppressions(email) SELECT DISTINCT email FROM company_referrals WHERE declined_at IS NOT NULL;
