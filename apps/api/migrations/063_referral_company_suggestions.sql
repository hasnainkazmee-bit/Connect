-- A sender's suggestion is separate from the recipient's company selection.
-- It grants neither ownership, membership, nor completed referral credit.
ALTER TABLE company_referrals
  ADD COLUMN suggested_company_id uuid REFERENCES companies(id) ON DELETE SET NULL,
  ADD CONSTRAINT referral_suggestion_separate_company
    CHECK(suggested_company_id IS DISTINCT FROM company_id);
