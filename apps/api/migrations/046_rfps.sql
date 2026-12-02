-- Formal RFPs are independent of job listings and their quote/award lifecycle.
CREATE TABLE rfps (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL REFERENCES companies,
 created_by uuid NOT NULL REFERENCES users, updated_by uuid NOT NULL REFERENCES users,
 brief jsonb NOT NULL DEFAULT '{}', status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','open','closed','selected')),
 visibility text NOT NULL DEFAULT 'public' CHECK(visibility IN ('public','invite_only')),
 version integer NOT NULL DEFAULT 1 CHECK(version>0), is_demo boolean NOT NULL,
 selected_proposal_id uuid, selected_company_id uuid REFERENCES companies,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), published_at timestamptz,
 CHECK((status='selected')=(selected_proposal_id IS NOT NULL AND selected_company_id IS NOT NULL))
);
CREATE INDEX rfps_company ON rfps(company_id,updated_at DESC);
CREATE INDEX rfps_directory ON rfps(is_demo,published_at DESC) WHERE status<>'draft';
CREATE TABLE rfp_versions (
 rfp_id uuid NOT NULL REFERENCES rfps ON DELETE CASCADE, version integer NOT NULL,
 brief jsonb NOT NULL, status text NOT NULL, author_id uuid NOT NULL REFERENCES users,
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(rfp_id,version)
);
CREATE TABLE rfp_invitations (
 rfp_id uuid NOT NULL REFERENCES rfps ON DELETE CASCADE, company_id uuid NOT NULL REFERENCES companies,
 invited_by uuid NOT NULL REFERENCES users, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(rfp_id,company_id)
);
CREATE TABLE rfp_saved (
 rfp_id uuid NOT NULL REFERENCES rfps ON DELETE CASCADE, user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(rfp_id,user_id)
);
CREATE TABLE rfp_proposals (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), rfp_id uuid NOT NULL REFERENCES rfps ON DELETE CASCADE,
 company_id uuid NOT NULL REFERENCES companies, author_id uuid NOT NULL REFERENCES users,
 draft jsonb NOT NULL DEFAULT '{}', submitted jsonb, version integer NOT NULL DEFAULT 1 CHECK(version>0),
 revision integer NOT NULL DEFAULT 0 CHECK(revision>=0), submitted_version integer,
 submitted_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(rfp_id,company_id), UNIQUE(rfp_id,id)
);
CREATE TABLE rfp_proposal_versions (
 proposal_id uuid NOT NULL REFERENCES rfp_proposals ON DELETE CASCADE, revision integer NOT NULL,
 proposal jsonb NOT NULL, rfp_version integer NOT NULL, author_id uuid NOT NULL REFERENCES users,
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(proposal_id,revision)
);
ALTER TABLE rfps ADD CONSTRAINT rfp_selected_proposal_same_rfp FOREIGN KEY(id,selected_proposal_id) REFERENCES rfp_proposals(rfp_id,id) DEFERRABLE INITIALLY DEFERRED;
CREATE TABLE rfp_files (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), rfp_id uuid NOT NULL REFERENCES rfps ON DELETE CASCADE,
 company_id uuid NOT NULL REFERENCES companies, author_id uuid NOT NULL REFERENCES users,
 purpose text NOT NULL CHECK(purpose IN ('brief','proposal')), original_name text NOT NULL,
 storage_key text NOT NULL UNIQUE, storage_backend text NOT NULL CHECK(storage_backend IN ('local','s3')),
 mime_type text NOT NULL, size bigint NOT NULL CHECK(size>0 AND size<=104857600), sha256 text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX rfp_files_company ON rfp_files(company_id);
-- Called for every read and notification delivery, including after company blocks.
CREATE FUNCTION rfp_can_read(rid uuid,cid uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT 1 FROM rfps r JOIN companies c ON c.id=cid WHERE r.id=rid AND r.is_demo=c.is_demo
 AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.blocker_id=r.company_id AND b.blocked_id=cid) OR (b.blocker_id=cid AND b.blocked_id=r.company_id))
 AND (r.company_id=cid OR (r.status<>'draft' AND (r.visibility='public' OR EXISTS(SELECT 1 FROM rfp_invitations i WHERE i.rfp_id=r.id AND i.company_id=cid)))))
$$;
