import { escapeHTML as e } from "./shared/public-seo.js";
import {
  companyIndexable,
  publicCompanyCard,
  pageSize,
  pagePath,
  paginationHTML,
  breadcrumbsHTML,
  type Snapshot,
  type DiscoveryResult,
} from "./public-discovery.js";
const types: Record<
  string,
  { type: string; name: string; description: string; guide: string }
> = {
  installers: {
    type: "Installer",
    name: "Solar installation companies",
    description:
      "Find companies that install solar and storage systems for homes, businesses and larger projects.",
    guide:
      "Compare residential, commercial and utility project experience. Confirm electrical licensing, site coverage, permitting responsibilities and who will commission the system.",
  },
  manufacturers: {
    type: "Manufacturer",
    name: "Solar equipment manufacturers",
    description:
      "Explore solar panel, inverter and battery manufacturers, their product lines, manufacturing origins and published credentials.",
    guide:
      "Compare the exact product family, manufacturing origin, compatible equipment and supporting documents. Certification applies to the named model or scope; a company badge does not certify every product.",
  },
  developers: {
    type: "Developer",
    name: "Solar and storage project developers",
    description:
      "Discover companies developing solar and energy storage projects. Explore their focus, project experience and services.",
    guide:
      "Clarify responsibility for site control, feasibility, interconnection, financing and construction. Discuss comparable project sizes and regions before sharing a project brief.",
  },
  distributors: {
    type: "Distributor",
    name: "Solar equipment distributors",
    description:
      "Find solar distributors and compare the equipment, services and locations listed on their company profiles.",
    guide:
      "Confirm the exact model, current stock, shipment origin, delivery date, warranty channel and payment terms directly with the distributor.",
  },
  epc: {
    type: "EPC",
    name: "Solar EPC companies",
    description:
      "Compare companies offering engineering, procurement and construction for solar projects.",
    guide:
      "Define the full scope, including engineering, procurement, installation, testing and handover. Ask which activities are self-performed and which use subcontractors.",
  },
  contractors: {
    type: "Contractor",
    name: "Solar industry contractors",
    description:
      "Explore contractors offering electrical, roofing, installation crews and other contracted work for solar projects.",
    guide:
      "Specify the work package, site access, schedule and required documentation. Confirm licenses, insurance, crew availability and similar completed work with the company.",
  },
};
const products: Record<
  string,
  { category: string; name: string; description: string }
> = {
  "solar-panels": {
    category: "solar-modules",
    name: "Solar panel manufacturers",
    description:
      "Compare manufacturers with researched solar module product lines. Explore panel technologies, manufacturing origins and source documents on each profile.",
  },
  batteries: {
    category: "battery-storage",
    name: "Battery storage manufacturers",
    description:
      "Explore manufacturers with researched battery and energy storage product lines, system applications and origin information.",
  },
  inverters: {
    category: "inverters",
    name: "Solar inverter manufacturers",
    description:
      "Compare manufacturers with researched solar inverter product lines. Review system applications, product details and source documents.",
  },
};
function selected(s: Snapshot, key: string, product?: string) {
  const t = types[key];
  if (!t) return [];
  return s.companies.filter(
    (c) =>
      companyIndexable(c) &&
      c.type === t.type &&
      (!product ||
        (c.product_categories || []).includes(products[product]?.category)),
  );
}
export function companyTypeLinks(s: Snapshot) {
  return [
    ...Object.entries(types).map(([key, t]) => ({
      path: `/providers/types/${key}`,
      name: t.name,
      count: selected(s, key).length,
    })),
    ...Object.entries(products).map(([key, p]) => ({
      path: `/providers/types/manufacturers/${key}`,
      name: p.name,
      count: selected(s, "manufacturers", key).length,
    })),
  ].filter((l) => l.count >= 3);
}
const linksHTML = (links: ReturnType<typeof companyTypeLinks>) =>
  `<ul class="seo-links">${links.map((l) => `<li><a href="${l.path}">${e(l.name)}<small>${l.count} companies</small><span aria-hidden="true">→</span></a></li>`).join("")}</ul>`;
export function companyTypePage(
  s: Snapshot,
  path: string,
  origin: string,
): DiscoveryResult {
  const suffix = path.match(/\/page\/([1-9]\d{0,4})$/),
    base = suffix ? path.slice(0, -suffix[0].length) : path;
  const parts = base.split("/").filter(Boolean),
    key = parts[2],
    product = parts[3],
    number = suffix ? Number(suffix[1]) : 1;
  const breadcrumbs = [
    { name: "Companies", path: "/providers" },
    { name: "Company types", path: "/providers/types" },
  ];
  const missing = (): DiscoveryResult => ({
    title: "Page not found",
    description: "Explore solar companies by service or company type.",
    html: '<section class="seo-page"><h1>Company category not found</h1><a href="/providers/types">Browse company types</a></section>',
    path,
    status: 404,
    indexable: false,
    items: [],
    total: 0,
    page: 1,
    breadcrumbs,
  });
  if (!key) {
    if (number !== 1) return missing();
    const title = "Find companies across the solar industry",
      description =
        "Explore installers, manufacturers, distributors, EPCs, contractors and developers. Choose a business type, then compare company profiles and their work.";
    return {
      title,
      description,
      path: base,
      status: 200,
      indexable: true,
      items: [],
      total: 0,
      page: 1,
      breadcrumbs,
      html: `<div class="seo-page">${breadcrumbsHTML(breadcrumbs)}<header class="seo-intro"><h1>${title}</h1><p>${description}</p></header>${linksHTML(companyTypeLinks(s))}<section class="seo-guide"><div><h2>Looking for a local service?</h2><p>Browse installation, electrical, roofing and other services by state or city.</p><a href="/services">Explore services and locations →</a></div><div><h2>Put your company’s work in view</h2><p>Claim your profile, list your services and share project updates. Use Colabb to find work or hire other companies.</p><a href="/signup">Join Colabb →</a></div></section></div>`,
    };
  }
  if (
    !types[key] ||
    parts.length > 4 ||
    (product && (key !== "manufacturers" || !products[product]))
  )
    return missing();
  const t = types[key],
    rows = selected(s, key, product),
    shown = rows.slice((number - 1) * pageSize, number * pageSize);
  if (!shown.length) return missing();
  const title = product ? products[product].name : t.name,
    description = product ? products[product].description : t.description;
  breadcrumbs.push({ name: t.name, path: `/providers/types/${key}` });
  if (product) breadcrumbs.push({ name: title, path: base });
  return {
    title,
    description,
    path: pagePath(base, number),
    status: 200,
    indexable: rows.length >= 3,
    items: shown,
    total: rows.length,
    page: number,
    breadcrumbs,
    html: `<div class="seo-page">${breadcrumbsHTML(breadcrumbs)}<header class="seo-intro"><p class="seo-eyebrow">SOLAR INDUSTRY DIRECTORY</p><h1>${e(title)}</h1><p>${e(description)}</p></header><div class="seo-results-heading"><h2>${rows.length} companies to explore</h2><span>Page ${number} of ${Math.ceil(rows.length / pageSize)}</span></div><div class="seo-company-grid">${shown.map((c) => publicCompanyCard(c, origin)).join("")}</div>${paginationHTML(base, number, rows.length)}<section class="seo-guide"><div><h2>What to compare</h2><p>${e(t.guide)}</p></div><div><h2>How this list is compiled</h2><p>Companies match the business type recorded on their profiles.${product ? " Product categories require a researched product line with a source; a company name alone does not qualify." : ""} The On Colabb mark identifies a managed account. Confirm current qualifications and availability directly.</p><a href="/providers">Search all companies →</a></div></section><section class="seo-section"><h2>Explore related companies</h2>${linksHTML(companyTypeLinks(s).filter((l) => l.path !== base))}</section></div>`,
  };
}
