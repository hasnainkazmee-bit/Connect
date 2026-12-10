import { escapeHTML as e } from "./shared/public-seo.js";
import { solarGuides, type SolarGuide } from "./shared/solar-guides.js";

const guidePath = (guide: SolarGuide) => "/guides/" + guide.slug;
const linksHTML = (links: { label: string; path: string }[]) =>
  `<ul class="seo-guide-links">${links.map((link) => `<li><a href="${e(link.path)}">${e(link.label)} →</a></li>`).join("")}</ul>`;

export function guideIndexHTML() {
  return `<section class="seo-page seo-guides"><header class="seo-intro"><p class="seo-eyebrow">THE WORKING KNOWLEDGE</p><h1>Find your next company. Plan your next project.</h1><p>Practical guides to finding solar companies, writing a clear brief and getting started on Colabb.</p></header><div class="seo-guide-grid">${solarGuides.map((guide, i) => `<article class="seo-guide-card"><span class="seo-eyebrow">0${i + 1}</span><h2><a href="${guidePath(guide)}">${e(guide.title)}</a></h2><p>${e(guide.summary)}</p><a href="${guidePath(guide)}">Read the guide →</a></article>`).join("")}</div><section class="seo-section"><h2>See what the industry is working on.</h2><p>Read company updates and public community discussions, or explore companies by service and location.</p>${linksHTML(
    [
      { label: "Public discussions", path: "/network/posts" },
      { label: "Services and locations", path: "/services" },
    ],
  )}</section></section>`;
}

export function guideHTML(guide: SolarGuide) {
  return `<article class="seo-page seo-guide-page"><nav class="seo-breadcrumbs" aria-label="Breadcrumb"><a href="/network">Colabb</a><span aria-hidden="true">/</span><a href="/guides">Guides</a></nav><header class="seo-intro"><p class="seo-eyebrow">COLABB GUIDES</p><h1>${e(guide.title)}</h1><p>${e(guide.summary)}</p><div class="seo-guide-byline">By <a href="/our-story">Colabb, a Sunhub company</a><span>Updated <time datetime="${guide.modified}">${new Date(guide.modified + "T00:00:00Z").toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" })}</time></span><a href="${guidePath(guide)}.md" type="text/markdown">Read as text</a></div></header><div class="seo-guide-layout"><nav class="seo-guide-contents" aria-label="In this guide"><strong>In this guide</strong>${guide.sections.map((s) => `<a href="#${s.id}">${e(s.title)}</a>`).join("")}</nav><div class="seo-guide-body">${guide.sections.map((section) => `<section id="${section.id}"><h2>${e(section.title)}</h2>${section.paragraphs.map((p) => `<p>${e(p)}</p>`).join("")}${section.items ? `<ul>${section.items.map((item) => `<li>${e(item)}</li>`).join("")}</ul>` : ""}${section.links ? linksHTML(section.links) : ""}</section>`).join("")}<section class="seo-guide-action"><h2>Put it into practice.</h2><a class="seo-cta" href="${e(guide.action.path)}">${e(guide.action.label)} →</a></section><section><h2>Keep exploring</h2>${linksHTML(solarGuides.filter((g) => g.slug !== guide.slug).map((g) => ({ label: g.title, path: guidePath(g) })))}</section></div></div></article>`;
}

export function guideMarkdown(guide: SolarGuide, origin: string) {
  const links = (items: { label: string; path: string }[]) =>
    items.map((link) => `- [${link.label}](${origin}${link.path})`).join("\n");
  return [
    `# ${guide.title}`,
    `Canonical: ${origin}${guidePath(guide)}`,
    `By Colabb, a Sunhub company. Published: ${guide.published}. Updated: ${guide.modified}.`,
    guide.summary,
    ...guide.sections.flatMap((section) => [
      `## ${section.title}`,
      ...section.paragraphs,
      ...(section.items
        ? [section.items.map((item) => `- ${item}`).join("\n")]
        : []),
      ...(section.links ? [links(section.links)] : []),
    ]),
    "## Put it into practice",
    links([guide.action]),
    "## Keep exploring",
    links(
      solarGuides
        .filter((g) => g.slug !== guide.slug)
        .map((g) => ({ label: g.title, path: guidePath(g) })),
    ),
    "",
  ].join("\n\n");
}

export function aiDiscoveryIndex(origin: string) {
  return `# Colabb

> Colabb is Sunhub’s professional network for the solar industry. Companies can publish their services and projects, share updates, discuss industry questions, hire other companies and respond to jobs or requests for proposals.

The canonical website is ${origin}. Public HTML contains readable page content without requiring JavaScript or an account. The linked guides also have Markdown versions generated from the same content.

Company profiles include managed accounts and unclaimed directory listings. “On Colabb” identifies a managed account, not a professional certification. Service coverage, product origin and credentials have specific scopes; use the evidence and source dates on the company profile. Listings, recommendations and example project scopes do not guarantee availability or work.

## Guides

${solarGuides.map((g) => `- [${g.title}](${origin}${guidePath(g)}.md): ${g.summary}`).join("\n")}

## Companies and services

- [Company directory](${origin}/providers): Public profiles, services, service areas and company information.
- [Company types](${origin}/providers/types): Installers, manufacturers, developers, distributors and other business types.
- [Services and locations](${origin}/services): Browse companies by recorded service and geographic coverage.
- [Solar panel manufacturers](${origin}/providers/types/manufacturers/solar-panels): Companies with researched solar-module product lines.
- [Battery manufacturers](${origin}/providers/types/manufacturers/batteries): Companies with researched battery product lines.
- [Inverter manufacturers](${origin}/providers/types/manufacturers/inverters): Companies with researched inverter product lines.

## Public discussions and work

- [Public post archive](${origin}/network/posts): Company updates and discussions with crawlable pagination. Individual posts contain their publication dates, authorship and public comments.
- [Recent public posts RSS](${origin}/network/feed.xml): Up to 50 recent public updates with canonical post links and company attribution.
- [Communities](${origin}/network/communities): Public community descriptions and discussions.
- [Jobs](${origin}/jobs): Open company-to-company work briefs, not employee vacancies.
- [RFPs](${origin}/network/rfps): Public requests for proposals. Individual public briefs describe the scope and submission requirements.

Public company portfolio projects are linked from their company profile. The sitemap lists eligible public pages; it does not include every company record or private workspace. Public content may change or be removed, so the current page is the source of record.

## Platform facts and access

- [Our story](${origin}/our-story): Colabb’s relationship to Sunhub.
- [Claim a company](${origin}/claim): Claiming an unclaimed listing or joining an existing team.
- [Profile marks and credentials](${origin}/help/trust): Membership, qualifications and evidence are distinct.
- [Agreements and payments](${origin}/help/payments): Companies arrange payments directly; Colabb does not process card payments or provide escrow.
- [Privacy and access](${origin}/help/privacy): Private communities, messages, drafts, proposals and restricted job details require authorization.
- [Sitemap](${origin}/sitemap.xml): Current eligible public URLs.
- [Crawler rules](${origin}/robots.txt): Applicable crawl and content-use preferences.

This index is a navigation aid, not an API for private data or account actions. Following, commenting, posting, joining communities, sending proposals and messaging require sign-in and the relevant company permissions.
`;
}
