CREATE TABLE rfp_questions (
 id uuid PRIMARY KEY, rfp_id uuid NOT NULL REFERENCES rfps ON DELETE CASCADE,
 company_id uuid NOT NULL REFERENCES companies, author_id uuid NOT NULL REFERENCES users,
 question text NOT NULL CHECK(length(question) BETWEEN 5 AND 4000),
 answer text NOT NULL DEFAULT '' CHECK(length(answer)<=10000), shared boolean NOT NULL DEFAULT false,
 answered_by uuid REFERENCES users, answered_at timestamptz, version integer NOT NULL DEFAULT 1,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX rfp_questions_record ON rfp_questions(rfp_id,created_at);
CREATE TABLE rfp_addenda (
 id uuid PRIMARY KEY, rfp_id uuid NOT NULL REFERENCES rfps ON DELETE CASCADE,
 version integer NOT NULL, author_id uuid NOT NULL REFERENCES users,
 title text NOT NULL CHECK(length(title) BETWEEN 3 AND 160), body text NOT NULL CHECK(length(body) BETWEEN 10 AND 10000),
 previous_deadline date, deadline date, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(rfp_id,version)
);
CREATE TABLE rfp_addendum_acknowledgements (
 rfp_id uuid NOT NULL REFERENCES rfps ON DELETE CASCADE, company_id uuid NOT NULL REFERENCES companies,
 version integer NOT NULL, user_id uuid NOT NULL REFERENCES users, acknowledged_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(rfp_id,company_id), FOREIGN KEY(rfp_id,version) REFERENCES rfp_addenda(rfp_id,version)
);
CREATE TABLE rfp_proposal_reviews (
 proposal_id uuid NOT NULL REFERENCES rfp_proposals ON DELETE CASCADE, reviewer_id uuid NOT NULL REFERENCES users,
 proposal_revision integer NOT NULL, experience integer NOT NULL CHECK(experience BETWEEN 0 AND 10),
 approach integer NOT NULL CHECK(approach BETWEEN 0 AND 10), commercial integer NOT NULL CHECK(commercial BETWEEN 0 AND 10),
 notes text NOT NULL DEFAULT '' CHECK(length(notes)<=3000), shortlisted boolean NOT NULL DEFAULT false,
 version integer NOT NULL DEFAULT 1, updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(proposal_id,reviewer_id)
);
ALTER TABLE jobs ADD COLUMN source_rfp_id uuid UNIQUE REFERENCES rfps(id);
ALTER TABLE notification_preferences ADD COLUMN rfp_email boolean NOT NULL DEFAULT true;
ALTER TABLE email_outbox ADD COLUMN rfp_id uuid REFERENCES rfps ON DELETE CASCADE;
ALTER TABLE email_outbox ADD COLUMN recipient_user_id uuid REFERENCES users ON DELETE CASCADE;
ALTER TABLE email_outbox ADD COLUMN recipient_company_id uuid REFERENCES companies ON DELETE CASCADE;
ALTER TABLE email_outbox ADD COLUMN event_key text;
CREATE UNIQUE INDEX email_outbox_rfp_event ON email_outbox(recipient_user_id,event_key) WHERE rfp_id IS NOT NULL;
