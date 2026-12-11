import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { personalDomains } from "./shared/personal-email-domains.js";

export const referralDomain = z
  .string()
  .trim()
  .toLowerCase()
  .max(253)
  .regex(
    /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/,
  );

// Discovery only. A website or sender-confirmed suggestion never grants team
// access or turns an unsourced domain into proof for claiming a company.
export async function referralCompanySuggestions(
  db: Pool | PoolClient,
  domain: string,
  referringCompanyId: string,
) {
  if (personalDomains.has(domain)) return [];
  return (
    await db.query(
      `SELECT c.id,c.name,c.username,c.slug,c.logo_url,c.logo_style,c.location,c.type,c.listing_status
       FROM companies c
       WHERE c.id<>$2 AND c.profile_archived_at IS NULL AND NOT c.is_demo
       AND (EXISTS(SELECT 1 FROM company_claim_domains d WHERE d.company_id=c.id AND d.domain=$1)
         OR lower(split_part(split_part(split_part(split_part(
           regexp_replace(c.website,'^(https?://)?(www\\.)?','','i'),
           '/',1),'?',1),'#',1),':',1))=$1)
       ORDER BY EXISTS(SELECT 1 FROM company_claim_domains d WHERE d.company_id=c.id AND d.domain=$1) DESC,c.name,c.id
       LIMIT 12`,
      [domain, referringCompanyId],
    )
  ).rows;
}
