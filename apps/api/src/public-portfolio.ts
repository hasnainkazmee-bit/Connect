import { pool } from "./db.js";
import { companyPath, breadcrumbsHTML } from "./public-discovery.js";
import { escapeHTML as e, httpUrl } from "./shared/public-seo.js";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const portfolioIndexable = (description: string) =>
  description.trim().length >= 80;

// These are the existing public company-portfolio records, never jobs, RFP
// submissions, chat files or other members-only project workspaces.
export async function publicPortfolioPage(
  username: string,
  id: string,
  origin: string,
) {
  if (!uuid.test(id)) return null;
  const row = (
    await pool.query(
      `SELECT p.id,p.name,p.description,p.location,p.size,p.completed_year,p.image_url,p.url,
       c.name AS company_name,c.username,c.slug,c.logo_url
     FROM projects p JOIN companies c ON c.id=p.company_id
     WHERE p.id=$2 AND NOT c.is_demo AND c.profile_archived_at IS NULL
       AND NOT EXISTS(SELECT 1 FROM network_posts n WHERE n.project_id=p.id AND n.project_origin AND n.status<>'published')
       AND (c.username=$1 OR c.slug=$1 OR c.id::text=$1 OR c.id=(SELECT company_id FROM company_username_history WHERE username=$1))`,
      [username.toLowerCase(), id],
    )
  ).rows[0];
  if (!row) return null;
  const company = companyPath(row),
    path = `${company}/projects/${row.id}`;
  const title = `${row.name} — ${row.company_name}`;
  const description =
    row.description ||
    `${row.name}, a project added by ${row.company_name} on Colabb.`;
  const image = !["/assets/solar.jpg", "/assets/office.jpg"].includes(
    row.image_url,
  )
    ? httpUrl(row.image_url, origin)
    : undefined;
  const logo = httpUrl(row.logo_url, origin),
    website = httpUrl(row.url, origin);
  const breadcrumbs = [
    { name: "Companies", path: "/providers" },
    { name: row.company_name, path: company },
    { name: row.name, path },
  ];
  const facts = [
    ["Location", row.location],
    ["System size", row.size],
    ["Completed", row.completed_year],
  ];
  const html = `<article class="seo-page seo-project-page">${breadcrumbsHTML(breadcrumbs)}<header class="seo-intro"><p class="seo-eyebrow">COMPANY PROJECT</p><h1>${e(row.name)}</h1><a class="seo-project-byline" href="${e(company)}">${logo ? `<img src="${e(logo)}" alt="" width="40" height="40"/>` : ""}<span>By ${e(row.company_name)}</span></a></header>${image ? `<img class="seo-project-photo" src="${e(image)}" alt="${e(row.name)}"/>` : ""}<dl class="seo-project-facts">${facts
    .filter(([, value]) => value)
    .map(
      ([label, value]) => `<div><dt>${e(label)}</dt><dd>${e(value)}</dd></div>`,
    )
    .join(
      "",
    )}</dl>${row.description ? `<section class="seo-section"><h2>About this project</h2><p class="seo-preserve">${e(row.description)}</p></section>` : ""}${website ? `<p><a href="${e(website)}" rel="noopener noreferrer" target="_blank">Project website →</a></p>` : ""}<section class="seo-section"><a class="seo-cta" href="${e(company)}">View ${e(row.company_name)} →</a></section></article>`;
  return {
    path,
    title,
    description,
    image: image || logo,
    imageAlt: image ? row.name : row.company_name,
    indexable: portfolioIndexable(row.description),
    html,
    breadcrumbs,
    entity: {
      "@type": "CreativeWork",
      "@id": origin + path + "#project",
      url: origin + path,
      name: row.name,
      description,
      text: row.description || undefined,
      genre: "Company project case study",
      author: {
        "@type": "Organization",
        "@id": origin + company + "#company",
        name: row.company_name,
        url: origin + company,
      },
      image: image || undefined,
      contentLocation: row.location
        ? { "@type": "Place", name: row.location }
        : undefined,
      mainEntityOfPage: { "@id": origin + path + "#page" },
    },
  };
}

export async function publicPortfolioSitemap() {
  const { rows } = await pool.query(
    `SELECT p.id,p.description,c.username,c.slug FROM projects p JOIN companies c ON c.id=p.company_id
     WHERE NOT c.is_demo AND c.profile_archived_at IS NULL AND length(btrim(p.description))>=80
       AND NOT EXISTS(SELECT 1 FROM network_posts n WHERE n.project_id=p.id AND n.project_origin AND n.status<>'published')`,
  );
  return rows.map((row) => `${companyPath(row)}/projects/${row.id}`);
}
