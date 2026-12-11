ALTER TABLE company_referrals
  ADD COLUMN setup_kind text CHECK (setup_kind IN ('create','claim','join')),
  ADD COLUMN setup_company_id uuid REFERENCES companies(id) ON DELETE SET NULL;
