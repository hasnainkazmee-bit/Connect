-- Colabb referrals invite a separate business, never a teammate.
ALTER TABLE companies
  ADD COLUMN first_member_at timestamptz,
  ADD COLUMN referral_tier text NOT NULL DEFAULT 'none' CHECK (referral_tier IN ('none','verified','platinum')),
  ADD COLUMN referral_count integer NOT NULL DEFAULT 0 CHECK (referral_count>=0),
  ADD COLUMN referral_visibility_until timestamptz;
UPDATE companies c SET first_member_at=c.created_at WHERE EXISTS(SELECT 1 FROM memberships m WHERE m.company_id=c.id);
CREATE FUNCTION record_company_first_member() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE companies SET first_member_at=now() WHERE id=NEW.company_id AND first_member_at IS NULL;
  RETURN NEW;
END $$;
CREATE TRIGGER company_first_member AFTER INSERT ON memberships FOR EACH ROW EXECUTE FUNCTION record_company_first_member();

CREATE TABLE company_referrals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies ON DELETE CASCADE,
  invited_by uuid REFERENCES users ON DELETE SET NULL,
  email text NOT NULL CHECK(email=lower(email)),
  first_name text NOT NULL CHECK(length(first_name) BETWEEN 1 AND 80),
  token_hash text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  last_sent_at timestamptz NOT NULL DEFAULT now(),
  send_count integer NOT NULL DEFAULT 1,
  revoked_at timestamptz,
  declined_at timestamptz,
  accepted_at timestamptz,
  accepted_user_id uuid UNIQUE REFERENCES users ON DELETE SET NULL,
  joined_company_id uuid UNIQUE REFERENCES companies ON DELETE SET NULL,
  qualified_at timestamptz,
  qualified_domain text,
  progress_reason text NOT NULL DEFAULT '',
  checked_at timestamptz,
  CHECK(joined_company_id IS DISTINCT FROM company_id),
  UNIQUE(company_id,email)
);
CREATE UNIQUE INDEX company_referral_distinct_business ON company_referrals(qualified_domain) WHERE qualified_at IS NOT NULL;
CREATE INDEX company_referral_activity ON company_referrals(company_id,created_at DESC);
CREATE INDEX company_referral_recipient ON company_referrals(email,last_sent_at);
CREATE INDEX company_referral_pending ON company_referrals(checked_at NULLS FIRST) WHERE accepted_at IS NOT NULL AND qualified_at IS NULL AND revoked_at IS NULL AND declined_at IS NULL;
CREATE TABLE company_referral_awards (
  company_id uuid NOT NULL REFERENCES companies ON DELETE CASCADE,
  tier text NOT NULL CHECK(tier IN ('verified','platinum')),
  earned_at timestamptz NOT NULL DEFAULT now(),
  visibility_until timestamptz NOT NULL,
  PRIMARY KEY(company_id,tier)
);
ALTER TABLE email_outbox ADD COLUMN referral_id uuid REFERENCES company_referrals ON DELETE CASCADE;
CREATE INDEX email_outbox_referral ON email_outbox(referral_id) WHERE referral_id IS NOT NULL;
