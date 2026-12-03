-- Curated product facts are separate from installer licenses and company-wide credentials.
-- An origin statement applies only to the named product/family, never every SKU.
CREATE TABLE company_product_lines (
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  key text NOT NULL CHECK (key ~ '^[a-z][a-z0-9-]{1,79}$'),
  category text NOT NULL CHECK (category IN ('solar-modules','inverters','battery-storage')),
  name text NOT NULL CHECK (length(name) BETWEEN 2 AND 160),
  detail text NOT NULL CHECK (length(detail) BETWEEN 10 AND 700),
  origin_note text NOT NULL DEFAULT '' CHECK (length(origin_note) <= 500),
  source_url text NOT NULL CHECK (source_url ~ '^https://'),
  origin_source_url text CHECK (origin_source_url IS NULL OR origin_source_url ~ '^https://'),
  checked_at timestamptz NOT NULL,
  PRIMARY KEY (company_id,key)
);
CREATE INDEX company_product_lines_profile ON company_product_lines(company_id,category,name);
