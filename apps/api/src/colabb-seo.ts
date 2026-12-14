import { Router } from "express";
import fs from "node:fs/promises";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { pool } from "./db.js";
import { publicFeedOpening } from "./feed-opening.js";
import { publicMemberProfile } from "./member-profiles.js";
import {
  publicNetworkPage,
  publicNetworkSitemap,
  publicNetworkFeed,
} from "./public-network.js";
import { solarGuides, findSolarGuide } from "./shared/solar-guides.js";
import {
  guideIndexHTML,
  guideHTML,
  guideMarkdown,
  aiDiscoveryIndex,
} from "./public-guides.js";
import { companyTypePage, companyTypeLinks } from "./public-company-types.js";
import {
  publicPortfolioPage,
  publicPortfolioSitemap,
} from "./public-portfolio.js";
import { selectedWebUI, webDist } from "./web-ui.js";
import { helpTopics } from "./shared/help-content.js";
import {
  escapeHTML as e,
  httpUrl,
  headquarters,
  type PublicMetadata,
  type PublicPagePayload,
} from "./shared/public-seo.js";
import {
  discoverySnapshot,
  discoveryLinks,
  servicePage,
  companyPath,
  companyIndexable,
  publicCompanyCard,
  paginationHTML,
  breadcrumbsHTML,
  pagePath,
  pageSize,
  type PublicCompany,
} from "./public-discovery.js";

const marketing: Record<
  string,
  { file: string; title: string; description: string }
> = {
  "/hire": {
    file: "hire",
    title: "Hire a solar company | Colabb",
    description:
      "Post a solar job, compare company matches and proposals, then track tasks and approve the work on Colabb.",
  },
  "/find-work": {
    file: "work",
    title: "Find work for your solar company | Colabb",
    description:
      "Show your services and past projects, find solar jobs, send proposals and connect with potential clients on Colabb.",
  },
  "/how-it-works": {
    file: "how",
    title: "How Colabb works | Jobs, companies and Network",
    description:
      "See how jobs, proposals, task approvals, company messages, social posts and communities work on Colabb.",
  },
  "/our-story": {
    file: "story",
    title: "Our story | Colabb, a Sunhub company",
    description:
      "From YellowLite’s installation experience to Sunhub’s solar supply chain ecosystem and Colabb’s company network.",
  },
};
const privateRoots = new Set([
  "signin",
  "signup",
  "account",
  "claim",
  "settings",
  "messages",
  "requests",
  "invite",
  "welcome",
  "invite-to-colabb",
  "join-colabb",
  "join",
  "join-company",
  "inbox",
  "actions",
  "onboarding",
  "auth",
]);
const json = (v: unknown) =>
  JSON.stringify(v)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
const plain = (v: string, n = 180) => v.replace(/\s+/g, " ").trim().slice(0, n);
const graph = (origin: string, nodes: any[]) => ({
  "@context": "https://schema.org",
  "@graph": [
    ...nodes,
    ...[
      {
        "@type": "Organization",
        "@id": origin + "/#organization",
        name: "Colabb",
        url: origin + "/",
        logo: origin + "/brand/colabb-logo.png",
        parentOrganization: {
          "@type": "Organization",
          name: "Sunhub",
          url: "https://www.sunhub.com/",
        },
      },
      {
        "@type": "WebSite",
        "@id": origin + "/#website",
        url: origin + "/",
        name: "Colabb",
        alternateName: "Colabb by Sunhub",
        publisher: { "@id": origin + "/#organization" },
        inLanguage: "en-US",
      },
    ].filter(
      (node) => !nodes.some((existing) => existing["@id"] === node["@id"]),
    ),
  ],
});
const crumbs = (items: { name: string; path: string }[], origin: string) => ({
  "@type": "BreadcrumbList",
  itemListElement: items.map((b, i) => ({
    "@type": "ListItem",
    position: i + 1,
    name: b.name,
    item: origin + b.path,
  })),
});
const itemList = (items: { name: string; url: string }[], offset = 0) => ({
  "@type": "ItemList",
  numberOfItems: items.length,
  itemListElement: items.map((c, i) => ({
    "@type": "ListItem",
    position: offset + i + 1,
    name: c.name,
    url: c.url,
  })),
});
const publicRobots = "index,follow,max-image-preview:large";
type Resolved = {
  metadata: PublicMetadata;
  status: number;
  content: string;
  redirect?: string;
  discoveryHtml?: string;
};
function base(pathname: string, origin: string): Resolved {
  return {
    status: 200,
    content: "",
    metadata: {
      title: "Colabb | The working network for solar",
      description:
        "Find companies, collaborate on solar work and join industry communities on Colabb.",
      canonical: origin + pathname,
      robots: "noindex,follow",
      image: origin + "/brand/colabb-social-preview.png",
      imageAlt: "Colabb. No one builds solar alone.",
      imageWidth: 1200,
      imageHeight: 630,
      ogType: "website",
      schema: null,
    },
  };
}
function schemaPage(
  r: Resolved,
  type = "WebPage",
  extra: Record<string, unknown> = {},
) {
  return {
    "@type": type,
    "@id": r.metadata.canonical + "#page",
    url: r.metadata.canonical,
    name: r.metadata.title,
    description: r.metadata.description,
    isPartOf: { "@id": new URL("/#website", r.metadata.canonical).href },
    ...extra,
  };
}
export async function resolvePublicPage(
  input: string,
  origin: string,
): Promise<Resolved> {
  const url = new URL(input, origin),
    pathname = url.pathname,
    r = base(pathname, origin),
    parts = pathname.split("/").filter(Boolean);
  const missing = () => {
    r.status = 404;
    r.metadata.title = "Page not found | Colabb";
    r.content =
      '<section class="seo-page"><h1>We could not find that page.</h1><a href="/services">Explore companies by service →</a></section>';
    return r;
  };
  // Only known paths are resolved; query values never select private records.
  if (pathname.length > 400) return missing();
  if (pathname === "/")
    return { ...r, redirect: "/network" + url.search, status: 301 };
  if (pathname.length > 1 && pathname.endsWith("/"))
    return {
      ...r,
      redirect: pathname.replace(/\/+$/, "") + url.search,
      status: 301,
    };
  if (parts[0] === "directory")
    return { ...r, redirect: "/providers", status: 301 };
  if (parts[0] === "people") {
    if (parts.length !== 2) return missing();
    const person = await publicMemberProfile(parts[1]);
    if (!person) return missing();
    r.metadata.title = person.name + " | Colabb";
    r.metadata.description = person.bio
      ? plain(person.bio, 160)
      : "View this member’s public profile on Colabb.";
    // Profiles are shareable, but never automatically enrolled in search indexing.
    r.metadata.robots = "noindex,follow";
    r.content = `<article class="seo-page"><h1>${e(person.name)}</h1>${person.avatar_url ? `<img src="${e(person.avatar_url)}" alt="" width="80" height="80"/>` : ""}${person.companies.map((c) => `<p>${c.title ? e(c.title) + " at " : ""}<a href="/${e(c.username || c.slug)}">${e(c.name)}</a></p>`).join("")}${person.bio ? `<section><h2>About</h2><p class="seo-preserve">${e(person.bio)}</p></section>` : ""}${person.linkedin_url ? `<a href="${e(person.linkedin_url)}" rel="nofollow noopener">LinkedIn profile</a>` : ""}</article>`;
    return r;
  }
  if (
    parts.length === 3 &&
    parts[1] === "projects" &&
    !privateRoots.has(parts[0])
  ) {
    let username: string;
    try {
      username = decodeURIComponent(parts[0]);
    } catch {
      return missing();
    }
    const project = await publicPortfolioPage(username, parts[2], origin);
    if (!project) return missing();
    if (pathname !== project.path)
      return { ...r, redirect: project.path + url.search, status: 301 };
    r.metadata.title = project.title + " | Colabb";
    r.metadata.description = plain(project.description);
    r.metadata.robots =
      project.indexable &&
      ![...url.searchParams.keys()].some(
        (k) => !/^utm_|^(gclid|fbclid)$/.test(k),
      )
        ? publicRobots
        : "noindex,follow";
    if (project.image) {
      r.metadata.image = project.image;
      r.metadata.imageAlt = project.imageAlt;
      r.metadata.imageWidth = undefined;
      r.metadata.imageHeight = undefined;
    }
    r.content = r.discoveryHtml = project.html;
    r.metadata.schema = graph(origin, [
      schemaPage(r, "WebPage", { mainEntity: project.entity }),
      crumbs(project.breadcrumbs, origin),
    ]);
    return r;
  }
  if (parts[0] === "claim") {
    if (parts.length > 2) return missing();
    if (parts.length === 1) {
      r.metadata.title = "Claim your company profile | Colabb";
      r.metadata.description =
        "Find and claim your solar company's Colabb profile. Add your services, showcase projects, share updates and connect with customers and other companies.";
      r.metadata.robots = url.search ? "noindex,follow" : publicRobots;
      r.content =
        '<article class="seo-page"><header class="seo-intro"><h1>Claim your company profile.</h1><p>Your company may already be on Colabb. Find its listing, verify that you can manage it, and make it your own.</p></header><section class="seo-section"><h2>Show what your company does</h2><p>Update your overview, services and service areas. Add project photos and share updates with the solar industry.</p><h2>Get hired and hire other companies</h2><p>Connect with potential customers, find work and meet companies for your next project.</p><h2>Bring your team</h2><p>Invite teammates with their own logins and permissions. Existing followers and company records stay with the profile.</p><h2>Verify your access</h2><p>Create an account and verify your email. Authority to manage the company is checked separately. If your company already has an administrator, request to join its team.</p><a class="seo-cta" href="/providers">Find your company →</a></section></article>';
      r.metadata.schema = graph(origin, [
        schemaPage(r),
        crumbs(
          [
            { name: "Companies", path: "/providers" },
            { name: "Claim your company", path: "/claim" },
          ],
          origin,
        ),
      ]);
      return r;
    }
    let key: string;
    try {
      key = decodeURIComponent(parts[1]).toLowerCase();
    } catch {
      return missing();
    }
    const c = (
      await pool.query(
        `SELECT id,name,username,slug,location,logo_url,listing_status FROM companies WHERE NOT is_demo AND profile_archived_at IS NULL AND (username=$1 OR slug=$1 OR id::text=$1 OR id=(SELECT company_id FROM company_username_history WHERE username=$1)) LIMIT 1`,
        [key],
      )
    ).rows[0];
    if (!c) return missing();
    const profile = companyPath(c),
      canonical = "/claim" + profile;
    if (pathname !== canonical)
      return { ...r, redirect: canonical, status: 301 };
    const unclaimed = c.listing_status === "unclaimed";
    r.metadata.title = (unclaimed ? "Claim " : "Join ") + c.name + " on Colabb";
    r.metadata.description = unclaimed
      ? `Manage ${c.name}'s company profile, showcase projects and services, and connect with the solar industry. Verify your access to get started.`
      : `${c.name}'s profile is already managed. Request access or ask your company's administrator to invite you to the team.`;
    // Outreach links have company-specific previews. The public company profile
    // is the search result; account/ownership actions do not duplicate it.
    r.metadata.robots = "noindex,follow";
    const logo = httpUrl(c.logo_url, origin);
    if (logo) {
      r.metadata.image = logo;
      r.metadata.imageAlt = c.name + " logo";
      r.metadata.imageWidth = undefined;
      r.metadata.imageHeight = undefined;
    }
    r.content = `<article class="seo-page"><header class="seo-intro">${logo ? `<img src="${e(logo)}" alt="${e(c.name)}" width="76" height="76"/>` : ""}<h1>${e(unclaimed ? "Claim " + c.name + "." : "Join " + c.name + ".")}</h1><p>${e(r.metadata.description)}</p>${c.location ? `<p>${e(c.location)}</p>` : ""}</header><section class="seo-section"><p>Verifying your email confirms your sign-in. Your authority to manage this company is checked separately.</p><a class="seo-cta" href="${e(profile)}">View company profile →</a></section></article>`;
    r.metadata.schema = graph(origin, [
      schemaPage(r, "WebPage", {
        about: {
          "@type": "Organization",
          "@id": origin + profile + "#company",
          name: c.name,
          url: origin + profile,
        },
      }),
    ]);
    return r;
  }
  // The retired company-update URLs keep their existing Colabb redirect.
  // Network posts use company-scoped URLs; these are older company updates.
  if (parts[0] === "posts" && parts.length === 2)
    return { ...r, redirect: "/providers", status: 303 };
  const scopedPost = parts[1] === "posts" && !privateRoots.has(parts[0]);
  if (parts[0] === "network" || scopedPost) {
    if (
      pathname.endsWith("/page/1") &&
      !/^\/[^/]+\/posts\/[0-9a-f-]{36}/i.test(pathname)
    ) {
      const target = pathname
        .replace(/\/comments\/page\/1$/, "")
        .replace(/\/page\/1$/, "");
      if (await publicNetworkPage(target, origin))
        return { ...r, redirect: target, status: 301 };
    }
    // Personal posts use permanent per-post links, independent of handle
    // changes. Like member profiles they are shareable but not auto-indexed.
    if (parts[0] === "network" && parts[1] === "posts" && parts.length === 3 &&
        /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(parts[2])) {
      const note = (await pool.query(
        `SELECT p.body, member_public_identity(p.author_id) AS author, p.created_at, p.updated_at
         FROM network_posts p WHERE p.id=$1 AND p.company_id IS NULL
         AND network_can_read_post(p.id,NULL,false)`, [parts[2]])).rows[0];
      if (note) {
        r.metadata.title = note.author.name + " on Colabb";
        r.metadata.description = plain(note.body, 160) || "See this post on Colabb.";
        r.metadata.robots = "noindex,follow";
        r.metadata.ogType = "article";
        r.metadata.published = note.created_at.toISOString();
        r.metadata.modified = note.updated_at.toISOString();
        r.content = `<article class="seo-page"><h1><a href="${e(note.author.profile_url)}">${e(note.author.name)}</a></h1><p class="seo-preserve">${e(note.body)}</p></article>`;
        return r;
      }
    }
    const network = await publicNetworkPage(pathname, origin);
    if (network) {
      if (network.path && network.path !== pathname)
        return { ...r, redirect: network.path + url.search, status: 301 };
      r.content = network.content;
      if (network.archive) r.discoveryHtml = network.content;
      r.metadata.title = network.title;
      r.metadata.description = network.description;
      if (network.image) {
        r.metadata.image = network.image;
        r.metadata.imageAlt = network.imageAlt || network.title;
        r.metadata.imageWidth = network.imageWidth;
        r.metadata.imageHeight = network.imageHeight;
      }
      r.metadata.ogType = network.published ? "article" : "website";
      r.metadata.published = network.published;
      r.metadata.modified = network.modified;
      const filtered = [...url.searchParams.keys()].some(
        (k) => !/^utm_|^(gclid|fbclid)$/.test(k),
      );
      r.metadata.robots = filtered ? "noindex,follow" : publicRobots;
      r.metadata.schema = graph(origin, [
        schemaPage(r, network.type, { mainEntity: network.entity }),
      ]);
      return r;
    }
    // Missing, deleted and private public-content URLs must not become indexable
    // sign-in pages. Member-only content still loads through the authorized API.
    if (
      scopedPost ||
      ["posts", "companies"].includes(parts[1]) ||
      (["communities", "rfps"].includes(parts[1]) &&
        parts[2] &&
        parts[2] !== "new" &&
        !["edit", "manage"].includes(parts[3]))
    )
      return missing();
  }

  if (marketing[pathname]) {
    const m = marketing[pathname];
    r.metadata.title = m.title;
    r.metadata.description = m.description;
    r.metadata.robots = publicRobots;
    r.content = await template("marketing-" + m.file + ".html");
    r.metadata.schema = graph(origin, [
      {
        "@type": "Organization",
        "@id": origin + "/#organization",
        name: "Colabb",
        url: origin + "/",
        logo: {
          "@type": "ImageObject",
          url: origin + "/brand/colabb-logo.png",
        },
        parentOrganization: {
          "@type": "Organization",
          name: "Sunhub",
          url: "https://www.sunhub.com/",
        },
      },
      {
        "@type": "WebSite",
        "@id": origin + "/#website",
        url: origin + "/",
        name: "Colabb",
        publisher: { "@id": origin + "/#organization" },
        inLanguage: "en",
      },
      schemaPage(r, pathname === "/our-story" ? "AboutPage" : "WebPage"),
    ]);
    return r;
  }
  if (parts[0] === "guides") {
    const guide = parts.length === 2 ? findSolarGuide(parts[1]) : undefined;
    if (parts.length > 2 || (parts.length === 2 && !guide)) return missing();
    r.metadata.title = guide
      ? guide.title + " | Colabb"
      : "Solar company and project guides | Colabb";
    r.metadata.description = guide
      ? plain(guide.summary)
      : "Practical guides to finding solar companies, choosing between jobs and RFPs, and hiring or finding work on Colabb.";
    r.metadata.robots = [...url.searchParams.keys()].some(
      (k) => !/^utm_|^(gclid|fbclid)$/.test(k),
    )
      ? "noindex,follow"
      : publicRobots;
    r.content = guide ? guideHTML(guide) : guideIndexHTML();
    r.discoveryHtml = r.content;
    const article = guide
      ? {
          "@type": "Article",
          "@id": r.metadata.canonical + "#article",
          headline: guide.title,
          description: guide.summary,
          url: r.metadata.canonical,
          mainEntityOfPage: { "@id": r.metadata.canonical + "#page" },
          author: { "@id": origin + "/#organization" },
          publisher: { "@id": origin + "/#organization" },
          datePublished: guide.published,
          dateModified: guide.modified,
          inLanguage: "en-US",
          articleSection: "Solar company and project guides",
          articleBody: [
            guide.summary,
            ...guide.sections.flatMap((s) => [
              s.title,
              ...s.paragraphs,
              ...(s.items || []),
            ]),
          ].join("\n\n"),
        }
      : undefined;
    if (guide) {
      r.metadata.ogType = "article";
      r.metadata.published = guide.published;
      r.metadata.modified = guide.modified;
    }
    r.metadata.schema = graph(origin, [
      schemaPage(r, guide ? "WebPage" : "CollectionPage", {
        mainEntity: article
          ? { "@id": article["@id"] }
          : itemList(
              solarGuides.map((g) => ({
                name: g.title,
                url: origin + "/guides/" + g.slug,
              })),
            ),
      }),
      ...(article ? [article] : []),
      crumbs(
        [
          { name: "Colabb", path: "/network" },
          { name: "Guides", path: "/guides" },
          ...(guide ? [{ name: guide.title, path: pathname }] : []),
        ],
        origin,
      ),
    ]);
    return r;
  }
  if (
    parts[0] === "services" ||
    pathname === "/providers/types" ||
    pathname.startsWith("/providers/types/")
  ) {
    if (pathname.endsWith("/page/1"))
      return { ...r, redirect: pathname.slice(0, -7), status: 301 };
    const s = await discoverySnapshot(),
      d =
        parts[0] === "services"
          ? servicePage(s, pathname, origin)
          : companyTypePage(s, pathname, origin);
    r.status = d.status;
    r.content = d.html;
    r.discoveryHtml = d.html;
    r.metadata.title =
      d.title + (d.page > 1 ? " — Page " + d.page : "") + " | Colabb";
    r.metadata.description = plain(d.description);
    r.metadata.canonical = origin + d.path;
    // Campaign parameters don't create pages; filters must not be indexed.
    const filtered = [...url.searchParams.keys()].some(
      (k) => !/^utm_|^(gclid|fbclid)$/.test(k),
    );
    r.metadata.robots =
      d.indexable && !filtered ? publicRobots : "noindex,follow";
    if (d.status === 200)
      r.metadata.schema = graph(origin, [
        schemaPage(r, "CollectionPage", {
          mainEntity: itemList(
            d.items.map((c) => ({
              name: c.name,
              url: origin + companyPath(c),
            })),
            (d.page - 1) * pageSize,
          ),
        }),
        crumbs(d.breadcrumbs, origin),
      ]);
    return r;
  }
  if (parts[0] === "help") {
    const key = parts[1] || "help",
      h = helpTopics[key];
    if (!h || parts.length > 2) return missing();
    if (pathname === "/help/help")
      return { ...r, redirect: "/help", status: 301 };
    r.metadata.title = h.title.replace(/\.$/, "") + " | Colabb";
    r.metadata.description = h.intro;
    r.metadata.robots = publicRobots;
    r.content = `<article class="colabb-help"><a href="/">Back to Colabb</a><p class="colabb-eyebrow">THE USEFUL DETAILS</p><h1>${e(h.title)}</h1><p class="colabb-help-intro">${e(h.intro)}</p><div class="colabb-help-layout"><nav aria-label="Help topics"><a href="/guides">Solar guides</a>${Object.keys(
      helpTopics,
    )
      .map(
        (k) =>
          `<a href="${k === "help" ? "/help" : "/help/" + k}">${e(k === "help" ? "Getting started" : k[0].toUpperCase() + k.slice(1))}</a>`,
      )
      .join(
        "",
      )}</nav><div>${h.sections.map(([title, body]) => `<section><h2>${e(title)}</h2><p>${e(body)}</p></section>`).join("")}</div></div></article>`;
    r.metadata.schema = graph(origin, [
      schemaPage(r),
      crumbs(
        [
          { name: "Colabb", path: "/" },
          { name: "Help", path: "/help" },
          ...(parts.length > 1 ? [{ name: h.title, path: pathname }] : []),
        ],
        origin,
      ),
    ]);
    return r;
  }
  if (parts[0] === "providers") {
    if (
      url.searchParams.size === 1 &&
      /^[1-9]\d{0,4}$/.test(url.searchParams.get("page") || "")
    )
      return {
        ...r,
        redirect: pagePath("/providers", Number(url.searchParams.get("page"))),
        status: 301,
      };
    if (
      parts.length !== 1 &&
      !(
        parts.length === 3 &&
        parts[1] === "page" &&
        /^[1-9]\d{0,4}$/.test(parts[2])
      )
    )
      return missing();
    const page = parts.length === 3 ? Number(parts[2]) : 1;
    if (parts.length === 3 && page === 1)
      return { ...r, redirect: "/providers", status: 301 };
    const s = await discoverySnapshot(),
      companies = s.companies,
      items = companies.slice((page - 1) * pageSize, page * pageSize);
    if (page > 1 && !items.length) return missing();
    r.metadata.title =
      "Find solar industry companies" +
      (page > 1 ? " — Page " + page : "") +
      " | Colabb";
    r.metadata.description =
      "Explore companies, products, and services across the solar industry. Compare installers, manufacturers, developers, contractors, and suppliers.";
    r.metadata.robots = [...url.searchParams.keys()].some(
      (k) => !/^utm_|^(gclid|fbclid)$/.test(k),
    )
      ? "noindex,follow"
      : publicRobots;
    const b = [
      { name: "Colabb", path: "/" },
      { name: "Companies", path: "/providers" },
    ];
    r.content = `<div class="seo-page">${breadcrumbsHTML(b)}<header class="seo-intro"><p class="seo-eyebrow">COMPANIES</p><h1>Find solar industry companies</h1><p>${e(r.metadata.description)}</p><a class="seo-cta" href="/services">Browse by service and location →</a><p><a href="/providers/types">Browse manufacturers, installers, developers and other company types →</a></p></header><div class="seo-company-grid">${items.map((c) => publicCompanyCard(c, origin)).join("")}</div>${paginationHTML("/providers", page, companies.length)}</div>`;
    if (page > 1) r.discoveryHtml = r.content;
    r.metadata.schema =
      r.metadata.robots === publicRobots
        ? graph(origin, [
            schemaPage(r, "CollectionPage", {
              mainEntity: itemList(
                items.map((c) => ({
                  name: c.name,
                  url: origin + companyPath(c),
                })),
                (page - 1) * pageSize,
              ),
            }),
            crumbs(b, origin),
          ])
        : null;
    return r;
  }
  if (
    parts[0] === "join-colabb" &&
    parts.length === 3 &&
    /^[a-f0-9]{24}$/.test(parts[2])
  ) {
    const invite = (
      await pool.query(
        `SELECT u.name AS inviter,c.name AS company,COALESCE(c.username,c.slug) AS username
      FROM company_referral_links l JOIN users u ON u.id=l.invited_by JOIN companies c ON c.id=l.company_id
      JOIN memberships m ON m.company_id=l.company_id AND m.user_id=l.invited_by
      WHERE l.code=$1 AND c.listing_status='managed' AND NOT c.is_demo AND c.profile_archived_at IS NULL`,
        [parts[2]],
      )
    ).rows[0];
    if (invite) {
      if (parts[1] !== invite.username) {
        r.status = 302;
        r.redirect = `/join-colabb/${invite.username}/${parts[2]}`;
        return r;
      }
      r.metadata.title = `${invite.inviter} from ${invite.company} invited you to Colabb`;
      r.metadata.description =
        "Show your work, get hired and find companies for your next project. Join the working network for solar.";
      r.content = `<section class="seo-page"><h1>${e(r.metadata.title)}</h1><p>${e(r.metadata.description)}</p></section>`;
      return r;
    }
    r.status = 404;
    r.metadata.title = "Invitation unavailable | Colabb";
    return r;
  }
  if (
    privateRoots.has(parts[0]) ||
    parts[0] === "network" ||
    parts[0] === "posts"
  ) {
    r.metadata.title =
      parts[0] === "network" && parts[1] === "rfps"
        ? "RFPs | Colabb"
        : parts[0] === "network"
          ? "Network | Colabb"
          : parts[0] === "signin"
            ? "Sign in | Colabb"
            : parts[0] === "signup"
              ? "Create your account | Colabb"
              : parts[0] === "invite-to-colabb"
                ? "Get Verified | Colabb"
                : "Your account | Colabb";
    r.content =
      parts[0] === "signup"
        ? '<section class="seo-page"><h1>Create your account</h1><p>Join Colabb to connect with companies and manage your work.</p><a href="/signin">Already have an account? Sign in</a></section>'
        : '<section class="seo-page"><h1>Sign in to Colabb</h1><p>Connect with companies and manage your work.</p><a href="/signup">Create an account</a></section>';
    return r;
  }
  if (parts[0] === "jobs" && parts[1] !== "companies") {
    if (
      parts.length === 2 &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        parts[1],
      )
    ) {
      const job = (
        await pool.query(
          `SELECT j.id,j.title,j.description,j.trade,j.location,j.start_window,j.quote_deadline,j.created_at,j.updated_at,c.name,c.username,c.slug FROM jobs j JOIN companies c ON c.id=j.hiring_company_id WHERE j.id=$1 AND j.visibility='open' AND j.status='open' AND (j.quote_deadline IS NULL OR j.quote_deadline>=now()) AND NOT c.is_demo AND c.profile_archived_at IS NULL AND j.title !~* '^(DEMO|TEST)\\M'`,
          [parts[1]],
        )
      ).rows[0];
      if (!job) return missing();
      r.metadata.title = job.title + " | Colabb";
      r.metadata.description = plain(job.description);
      r.metadata.robots = url.search ? "noindex,follow" : publicRobots;
      r.content = `<article class="seo-page"><nav class="seo-breadcrumbs"><a href="/jobs">Solar jobs</a><span>${e(job.title)}</span></nav><header class="seo-intro"><h1>${e(job.title)}</h1><p>${e(job.location)} · <a href="${e(companyPath(job))}">${e(job.name)}</a></p></header><section class="seo-section"><h2>Scope of work</h2><p class="seo-preserve">${e(job.description)}</p><p>Work category: ${e(job.trade)}</p>${job.start_window ? `<p>Start window: ${e(job.start_window)}</p>` : ""}${job.quote_deadline ? `<p>Quote deadline: ${new Date(job.quote_deadline).toISOString().slice(0, 10)}</p>` : ""}</section><a class="seo-cta" href="/signin">Sign in to respond →</a></article>`;
      r.metadata.schema = graph(origin, [
        schemaPage(r, "WebPage", {
          mainEntity: {
            "@type": "CreativeWork",
            name: job.title,
            text: job.description,
            genre: "Business-to-business work request",
            url: r.metadata.canonical,
            datePublished: new Date(job.created_at).toISOString(),
            dateModified: new Date(job.updated_at).toISOString(),
            author: {
              "@type": "Organization",
              name: job.name,
              url: origin + companyPath(job),
            },
          },
        }),
        crumbs(
          [
            { name: "Solar jobs", path: "/jobs" },
            { name: job.title, path: pathname },
          ],
          origin,
        ),
      ]);
      return r;
    }
    if (parts.length > 1) {
      r.metadata.title = "Job workspace | Colabb";
      r.content =
        '<section class="seo-page"><h1>Job workspace</h1><p>Open Colabb to view this job and the actions available to you.</p><a href="/jobs">Find work</a></section>';
      return r;
    }
    // Business-to-business requests are not employment JobPosting rich results.
    const jobs = (
      await pool.query(
        `SELECT j.id,j.title,j.description,j.location,c.name,c.username,c.slug FROM jobs j JOIN companies c ON c.id=j.hiring_company_id WHERE j.visibility='open' AND j.status='open' AND (j.quote_deadline IS NULL OR j.quote_deadline>=now()) AND NOT c.is_demo AND c.profile_archived_at IS NULL AND j.title !~* '^(DEMO|TEST)\\M' ORDER BY j.created_at DESC,j.id LIMIT 24`,
      )
    ).rows;
    r.metadata.title = "Find solar jobs and contract work | Colabb";
    r.metadata.description =
      "Find solar installation, electrical, roofing and other business opportunities. Read the scope, compare requirements and send a proposal on Colabb.";
    r.metadata.robots = url.search ? "noindex,follow" : publicRobots;
    r.content = `<div class="seo-page"><header class="seo-intro"><h1>Find work for your company.</h1><p>${r.metadata.description}</p></header>${jobs.length ? `<div class="seo-company-grid">${jobs.map((j) => `<article class="seo-company"><h2><a href="/jobs/${j.id}">${e(j.title)}</a></h2><p>${e(j.location)} · ${e(j.name)}</p><p>${e(plain(j.description, 360))}</p><a href="/jobs/${j.id}">View job →</a></article>`).join("")}</div>` : "<p>No public jobs are available right now. Set up your company profile to prepare for future work.</p>"}<a href="/find-work">How finding work on Colabb works →</a></div>`;
    r.metadata.schema = graph(origin, [
      schemaPage(r, "CollectionPage", {
        mainEntity: itemList(
          jobs.map((j) => ({ name: j.title, url: origin + "/jobs/" + j.id })),
        ),
      }),
    ]);
    return r;
  }
  if (
    parts.length === 1 ||
    (parts[0] === "company" && parts.length === 2) ||
    (parts[0] === "jobs" && parts[1] === "companies" && parts.length === 3)
  ) {
    let key: string;
    try {
      key = decodeURIComponent(parts.at(-1)!).toLowerCase();
    } catch {
      return missing();
    }
    const c = (
      await pool.query(
        `SELECT c.*,(c.listing_status='managed' AND EXISTS(SELECT 1 FROM memberships m WHERE m.company_id=c.id)) AS on_colabb,COALESCE(p.project_types,'{}') AS project_types FROM companies c LEFT JOIN provider_profiles p ON p.company_id=c.id WHERE c.profile_archived_at IS NULL AND (c.username=$1 OR c.slug=$1 OR c.id::text=$1 OR c.id=(SELECT company_id FROM company_username_history WHERE username=$1)) LIMIT 1`,
        [key],
      )
    ).rows[0] as PublicCompany | undefined;
    if (!c) return missing();
    const canonical = companyPath(c);
    if (pathname !== canonical)
      return { ...r, redirect: canonical, status: 301 };
    r.metadata.title =
      c.name + (c.location ? " — " + c.location : "") + " | Colabb";
    r.metadata.description = plain(
      c.description ||
        c.tagline ||
        `${c.name}: explore services and company information on Colabb.`,
    );
    r.metadata.robots = companyIndexable(c) ? publicRobots : "noindex,follow";
    const [projects, credentials, offers, reviews, products] =
      await Promise.all([
        pool.query(
          "SELECT w.id,w.name,w.description,w.location FROM projects w WHERE w.company_id=$1 AND NOT EXISTS(SELECT 1 FROM network_posts p WHERE p.project_id=w.id AND p.project_origin AND p.status<>'published') ORDER BY w.id LIMIT 12",
          [c.id],
        ),
        pool.query(
          "SELECT category,title,organization,scope_detail,source_url FROM company_credentials WHERE company_id=$1 ORDER BY category,title LIMIT 30",
          [c.id],
        ),
        pool.query(
          "SELECT o.title,o.detail,o.category_id,o.sectors FROM provider_current_candidates o WHERE o.company_id=$1 AND o.kind='service' ORDER BY o.title",
          [c.id],
        ),
        pool.query(
          "SELECT r.rating,r.body,u.name FROM company_reviews r JOIN users u ON u.id=r.user_id WHERE r.company_id=$1 AND NOT EXISTS(SELECT 1 FROM memberships m WHERE m.company_id=r.company_id AND m.user_id=r.user_id) ORDER BY r.created_at DESC LIMIT 10",
          [c.id],
        ),
        pool.query(
          "SELECT name,detail,origin_note,source_url,origin_source_url,checked_at FROM company_product_lines WHERE company_id=$1 ORDER BY category,name",
          [c.id],
        ),
      ]);
    const website = httpUrl(c.website, origin),
      logo = httpUrl(c.logo_url, origin),
      b = [
        { name: "Companies", path: "/providers" },
        { name: c.name, path: canonical },
      ];
    const cover =
      c.cover_url &&
      !["/assets/solar.jpg", "/assets/office.jpg"].includes(c.cover_url)
        ? httpUrl(c.cover_url, origin)
        : "";
    if (logo || cover) {
      r.metadata.image = logo || cover!;
      r.metadata.imageAlt = c.name + (logo ? " logo" : " company cover");
      r.metadata.imageWidth = undefined;
      r.metadata.imageHeight = undefined;
    }
    const productHTML = products.rows.length
      ? `<section class="seo-section"><h2>Manufactured products</h2>${products.rows.map((p) => `<article><h3>${e(p.name)}</h3><p>${e(p.detail)}</p>${p.origin_note ? `<p>Manufacturing origin: ${e(p.origin_note)}</p>` : ""}<a href="${e(httpUrl(p.source_url, origin))}" rel="noopener">Product source</a>${p.origin_source_url ? ` · <a href="${e(httpUrl(p.origin_source_url, origin))}" rel="noopener">Origin source</a>` : ""}<p>Source checked <time datetime="${new Date(p.checked_at).toISOString()}">${new Date(p.checked_at).toISOString().slice(0, 10)}</time>. Product details and certifications apply to the named family; confirm the current model with the manufacturer.</p></article>`).join("")}</section>`
      : "";
    const hq = headquarters(c.location);
    r.content = `<article class="seo-page seo-profile">${breadcrumbsHTML(b)}<div class="seo-profile-card">${cover ? `<div class="seo-profile-cover"><img src="${e(cover)}" alt="${e(c.name)} company cover" width="1200" height="165"/></div>` : ""}<header class="seo-profile-head">${logo ? `<img src="${e(logo)}" alt="" width="76" height="76"/>` : ""}<div><h1>${e(c.name)}</h1><p>${e(c.tagline)}</p>${c.location ? `<p>Based in ${e(c.location)}</p>` : ""}</div></header></div><section class="seo-section"><h2>Overview</h2><p class="seo-preserve">${e(c.description)}</p></section>${productHTML}<section class="seo-section" id="services"><h2>Services</h2>${offers.rows.length ? offers.rows.map((o) => `<article><h3>${e(o.title)}</h3><p>${e(o.detail)}</p>${o.sectors.length ? `<p>Project types: ${e(o.sectors.join(" · "))}</p>` : ""}<a href="/services/${e(o.category_id)}">Explore ${e(o.title.toLowerCase())} companies →</a></article>`).join("") : `<ul>${c.services.map((v) => `<li>${e(v)}</li>`).join("")}</ul>`}</section>${c.service_areas.length ? `<section class="seo-section"><h2>Service areas</h2><p>${e(c.service_areas.join(" · "))}</p></section>` : ""}${c.project_types.length ? `<section class="seo-section"><h2>Project types</h2><p>${e(c.project_types.join(" · "))}</p></section>` : ""}${credentials.rows.length ? `<section class="seo-section"><h2>Credentials and listings</h2>${credentials.rows.map((v) => `<article><h3>${e(v.title)}</h3><p>${e(v.category)} · ${e(v.organization)}</p>${v.scope_detail ? `<p>${e(v.scope_detail)}</p>` : ""}${httpUrl(v.source_url, origin) ? `<a href="${e(httpUrl(v.source_url, origin))}" rel="nofollow noopener">View source</a>` : ""}</article>`).join("")}</section>` : ""}${projects.rows.length ? `<section class="seo-section"><h2>Projects</h2>${projects.rows.map((v) => `<article><h3><a href="${e(canonical)}/projects/${v.id}">${e(v.name)}</a></h3><p>${e(v.location)}</p><p>${e(v.description)}</p></article>`).join("")}</section>` : ""}${reviews.rows.length ? `<section class="seo-section"><h2>Customer reviews</h2>${reviews.rows.map((v) => `<article><h3>${e(v.name)} · ${v.rating}/5</h3><p>${e(v.body)}</p></article>`).join("")}</section>` : ""}<section class="seo-section"><h2>Company updates</h2><a href="/network/companies/${c.id}">Read public posts from ${e(c.name)} →</a></section>${website ? `<section class="seo-section"><h2>Company website</h2><a href="${e(website)}" rel="noopener">${e(website)}</a></section>` : ""}</article>`;
    r.metadata.schema = graph(origin, [
      schemaPage(r, c.on_colabb ? "ProfilePage" : "WebPage", {
        mainEntity: { "@id": origin + canonical + "#company" },
      }),
      {
        "@type": "Organization",
        "@id": origin + canonical + "#company",
        name: c.name,
        url: origin + canonical,
        description: r.metadata.description,
        logo: logo || undefined,
        address: hq
          ? {
              "@type": "PostalAddress",
              addressLocality: hq.city,
              addressRegion: hq.state,
              addressCountry: "US",
            }
          : undefined,
        sameAs: website ? [website] : undefined,
        areaServed: c.service_areas,
        hasOfferCatalog: offers.rows.length
          ? {
              "@type": "OfferCatalog",
              name: "Services",
              itemListElement: offers.rows.map((o) => ({
                "@type": "Offer",
                itemOffered: {
                  "@type": "Service",
                  name: o.title,
                  description: o.detail,
                  provider: { "@id": origin + canonical + "#company" },
                },
              })),
            }
          : undefined,
      },
      crumbs(b, origin),
    ]);
    return r;
  }
  return missing();
}
const files = new Map<string, string>();
async function template(name: string) {
  if (process.env.NODE_ENV === "production" && files.has(name))
    return files.get(name)!;
  const content = await fs.readFile(path.join(webDist("colabb"), name), "utf8");
  files.set(name, content);
  return content;
}
function metadataHTML(m: PublicMetadata, nonce: string) {
  const meta = (key: string, value: string, property = false) =>
    `<meta data-colabb-seo ${property ? "property" : "name"}="${key}" content="${e(value)}"/>`;
  return (
    `<title>${e(m.title)}</title><link data-colabb-seo rel="canonical" href="${e(m.canonical)}"/>` +
    meta("description", m.description) +
    meta("robots", m.robots) +
    meta("og:title", m.title, true) +
    meta("og:description", m.description, true) +
    meta("og:url", m.canonical, true) +
    meta("og:type", m.ogType || "website", true) +
    meta("og:site_name", "Colabb", true) +
    meta("og:locale", "en_US", true) +
    meta("og:image", m.image, true) +
    (m.imageWidth ? meta("og:image:width", String(m.imageWidth), true) : "") +
    (m.imageHeight
      ? meta("og:image:height", String(m.imageHeight), true)
      : "") +
    (m.published ? meta("article:published_time", m.published, true) : "") +
    (m.modified ? meta("article:modified_time", m.modified, true) : "") +
    meta("og:image:alt", m.imageAlt, true) +
    meta("twitter:card", "summary_large_image") +
    meta("twitter:title", m.title) +
    meta("twitter:description", m.description) +
    meta("twitter:image", m.image) +
    meta("twitter:image:alt", m.imageAlt) +
    (m.schema
      ? `<script data-colabb-seo type="application/ld+json" nonce="${nonce}">${json(m.schema)}</script>`
      : "")
  );
}
const shell = (content: string) =>
  `<header class="mk-header"><div class="mk-header-inner"><a class="mk-brand" href="/" aria-label="Colabb home"><img src="/brand/marks/lockup-nav.svg" alt="Colabb" width="349" height="52"/></a><nav class="mk-nav" aria-label="Main navigation"><span class="colabb-nav-side"><a href="/jobs">Jobs</a><a href="/jobs/mine">My jobs</a></span><a href="/network" class="colabb-home-link" aria-label="Home" title="Home"><svg class="colabb-home-icon" xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path class="colabb-home-outline" d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8 M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path class="colabb-home-solid" d="M10.709 2.472a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2h-4v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8H5a2 2 0 0 1-2-2v-9a2 2 0 0 1 .709-1.528z"/></svg></a><span class="colabb-nav-side"><a href="/providers">Companies</a><a href="/inbox">Inbox</a></span></nav><div class="mk-header-actions"><a class="mk-btn" href="/jobs/new">Post a job</a><a class="mk-btn mk-primary" href="/signin">Sign in</a></div></div></header><main class="app-main">${content}</main><footer class="seo-footer"><a href="/guides">Solar guides</a><a href="/network/posts">Public discussions</a><a href="/providers/types">Company types</a><a href="/services">Browse services and locations</a><a href="/help">Help</a><a href="/help/privacy">Privacy</a><a href="/our-story">A Sunhub company</a></footer>`;
export function publicSEOApi() {
  const router = Router();
  router.get("/public-page", async (req, res) => {
    const input = typeof req.query.path === "string" ? req.query.path : "/";
    if (
      !input.startsWith("/") ||
      input.startsWith("//") ||
      input.includes("\\") ||
      input.length > 1200
    )
      return res.status(400).json({ error: "Invalid public page path." });
    const origin = (process.env.APP_ORIGIN || "http://localhost:5173").replace(
      /\/$/,
      "",
    );
    const r = await resolvePublicPage(input, origin);
    const payload: PublicPagePayload = {
      metadata: r.metadata,
      status: r.status,
      redirect: r.redirect,
      discoveryHtml: r.discoveryHtml,
    };
    res
      .set({ "Cache-Control": "no-store", "X-Robots-Tag": "noindex" })
      .json(payload);
  });
  return router;
}
export function colabbSEO() {
  const router = Router(),
    origin = (process.env.APP_ORIGIN || "http://localhost:5173").replace(
      /\/$/,
      "",
    );
  router.use((req, res, next) =>
    selectedWebUI(req) === "colabb" ? next() : next("router"),
  );
  router.get("/llms.txt", (_req, res) => {
    res.vary("Cookie");
    res.vary("User-Agent");
    res
      .set({
        "Cache-Control": "public, max-age=300",
        "X-Robots-Tag": "noindex",
      })
      .type("text/plain")
      .send(aiDiscoveryIndex(origin));
  });
  router.get("/guides/:slug.md", (req, res) => {
    const guide = findSolarGuide(req.params.slug);
    res.set({ "Cache-Control": "no-store", "X-Robots-Tag": "noindex" });
    if (!guide)
      return res.status(404).type("text/plain").send("Guide not found.");
    res
      .set(
        "Link",
        `<${origin}/guides/${guide.slug}>; rel="canonical", <${origin}/llms.txt>; rel="describedby"`,
      )
      .type("text/markdown")
      .send(guideMarkdown(guide, origin));
  });
  router.get("/network/feed.xml", async (_req, res) => {
    res
      .set({ "Cache-Control": "no-store", "X-Robots-Tag": "noindex" })
      .type("application/rss+xml")
      .send(await publicNetworkFeed(origin));
  });
  router.get("/robots.txt", (_req, res) => {
    // Rendering needs these public reads. Authorization, not robots.txt, protects
    // company workspaces. JSON responses carry X-Robots-Tag: noindex.
    res.vary("Cookie");
    res.vary("User-Agent");
    res
      .type("text/plain")
      .send(
        [
          "User-agent: *",
          "# Search and answer-engine retrieval use the same public routes.",
          "# Training restrictions managed at the edge remain unchanged.",
          "Content-Signal: ai-input=yes",
          "Allow: /",
          "Disallow: /api/",
          "Allow: /api/company-assets/",
          "Allow: /api/public-page?",
          "Allow: /api/session$",
          "Allow: /api/companies/",
          "Allow: /api/jobs/providers",
          "Allow: /api/jobs/provider-taxonomy",
          "Allow: /api/jobs/companies/",
          "Allow: /api/jobs$",
          "Allow: /api/jobs?",
          "Disallow: /account",
          "Disallow: /signin",
          "Disallow: /signup",
          "Disallow: /settings",
          "Disallow: /messages",
          "Disallow: /inbox",
          "Disallow: /actions",
          "Allow: /network$",
          "Allow: /network/feed.xml$",
          "Disallow: /network/",
          "Allow: /network/posts$",
          "Allow: /network/posts/",
          "Allow: /network/companies/",
          "Allow: /network/communities$",
          "Allow: /network/communities/",
          "Disallow: /network/communities/new",
          "Disallow: /network/communities/*/manage",
          "Allow: /network/rfps$",
          "Allow: /network/rfps/",
          "Disallow: /network/rfps/new",
          "Disallow: /network/rfps/*/edit",
          "Allow: /api/network-v2/bootstrap$",
          "Allow: /api/network-v2/posts",
          "Allow: /api/network-v2/communities",
          "Allow: /api/network-v2/files/",
          "Allow: /api/rfps$",
          "Allow: /api/rfps?",
          "Allow: /api/rfps/",
          "Disallow: /invite",
          "Disallow: /welcome/",
          "Disallow: /join",
          "Disallow: /_interface/",
          "Sitemap: " + origin + "/sitemap.xml",
          "",
        ].join("\n"),
      );
  });
  router.get("/sitemap.xml", async (_req, res) => {
    const s = await discoverySnapshot();
    const urls = [
      ...Object.keys(marketing),
      "/network",
      "/network/communities",
      "/network/posts",
      "/providers/types",
      "/network/rfps",
      "/providers",
      "/claim",
      "/jobs",
      "/services",
      "/guides",
      "/help",
      ...Object.keys(helpTopics)
        .filter((k) => k !== "help")
        .map((k) => "/help/" + k),
      ...s.companies.filter(companyIndexable).map(companyPath),
      ...discoveryLinks(s).map((l) => l.path),
      ...companyTypeLinks(s).map((l) => l.path),
    ];
    const entries = new Map(
      urls.map((path) => [
        path,
        { path, modified: undefined as string | undefined },
      ]),
    );
    for (const guide of solarGuides)
      entries.set("/guides/" + guide.slug, {
        path: "/guides/" + guide.slug,
        modified: guide.modified,
      });
    const publicJobs = await pool.query(
      `SELECT j.id,j.updated_at FROM jobs j JOIN companies c ON c.id=j.hiring_company_id WHERE j.visibility='open' AND j.status='open' AND (j.quote_deadline IS NULL OR j.quote_deadline>=now()) AND NOT c.is_demo AND c.profile_archived_at IS NULL AND j.title !~* '^(DEMO|TEST)\\M'`,
    );
    for (const job of publicJobs.rows)
      entries.set("/jobs/" + job.id, {
        path: "/jobs/" + job.id,
        modified: new Date(job.updated_at).toISOString(),
      });
    for (const entry of await publicNetworkSitemap())
      entries.set(entry.path, { path: entry.path, modified: entry.modified });
    for (const path of await publicPortfolioSitemap())
      entries.set(path, { path, modified: undefined });
    res.vary("Cookie");
    res.vary("User-Agent");
    res
      .set("Cache-Control", "public, max-age=60")
      .type("application/xml")
      .send(
        `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${[...entries.values()].map((entry) => `<url><loc>${e(origin + entry.path)}</loc>${entry.modified ? `<lastmod>${entry.modified}</lastmod>` : ""}</url>`).join("")}</urlset>`,
      );
  });
  router.get("/{*path}", async (req, res, next) => {
    if (
      req.path === "/robots.txt" ||
      req.path.startsWith("/api/") ||
      req.path.startsWith("/assets/") ||
      /\.[a-z0-9]+$/i.test(req.path)
    )
      return next();
    // Serve the bare home URL in one response. The client adopts /network
    // with replaceState and both entry points share its existing canonical.
    const startPath = req.originalUrl === "/" ? "/network" : req.originalUrl;
    const guestHome = (req.path === "/network" || req.originalUrl === "/") &&
      !/(?:^|;\s*)(?:sunhub|connect)_session=/.test(req.headers.cookie || "");
    const [r, opening] = await Promise.all([
      resolvePublicPage(startPath, origin),
      guestHome ? publicFeedOpening() : null,
    ]);
    if (r.redirect) {
      res.vary("Cookie");
      return res
        .set("Cache-Control", "no-store")
        .redirect(r.status, r.redirect);
    }
    const nonce = randomBytes(16).toString("base64");
    const payload: PublicPagePayload = {
      metadata: r.metadata,
      status: r.status,
      discoveryHtml: r.discoveryHtml,
    };
    const body = marketing[req.path] ? r.content : shell(r.content);
    const guide = /^\/guides\/[^/]+$/.test(req.path)
      ? findSolarGuide(req.path.split("/")[2])
      : undefined;
    const discoveryLinks = `<link rel="describedby" type="text/plain" href="${e(origin)}/llms.txt"/><link rel="alternate" type="application/rss+xml" title="Colabb public discussions" href="${e(origin)}/network/feed.xml"/>${guide ? `<link rel="alternate" type="text/markdown" title="Read as text" href="${e(origin)}/guides/${guide.slug}.md"/>` : ""}`;
    const home = req.path === "/" || req.path === "/network";
    const hints = home ? await template("feed-preload.html").catch(() => "")
      : req.path === "/signin" || req.path === "/signup"
        ? await template("access-preload.html").catch(() => "") : "";
    let documentHTML = await template("index.html");
    if (opening) {
      const [frame, details] = await Promise.all([template("feed-opening.html"), template("feed-details.js")]);
      // Let the inline public view paint without waiting for the app stylesheet.
      // Only trusted build tags are rewritten, before inserting any post text.
      documentHTML = documentHTML
        .replace("/*__FEED_DETAILS__*/", () => details)
        .replace("<html ", `<html data-guest="${opening.seed ? "seed" : "links"}" `)
        .replace('<link rel="modulepreload" crossorigin href="/assets/app-shell-', '<link rel="modulepreload" fetchpriority="high" crossorigin href="/assets/app-shell-')
        .replace('<img src="/brand/marks/wordmark-ink.svg"', '<img loading="lazy" src="/brand/marks/wordmark-ink.svg"')
        .replace(/<link rel="stylesheet"([^>]+)>/g,
          '<link rel="preload" as="style" data-application-css$1><noscript><link rel="stylesheet"$1></noscript>')
        .replace('<link rel="preload" as="image" href="/brand/marks/wordmark-ink.svg" />', "")
        .replace('<div id="colabb-startup" role="status" aria-label="Opening Colabb">',
          () => frame + '<div id="colabb-startup">')
        .replace('<div class="colabb-startup-brand">', '<!--public-feed--><div class="colabb-startup-brand">');
    }
    const html = documentHTML
      .replace("</head>", hints + "</head>")
      .replaceAll("__COLABB_BOOT_NONCE__", nonce)
      .replace(/<title>.*?<\/title>/s, "")
      .replace(/<meta\s+name="description"[^>]*>/s, "")
      .replace(
        "</head>",
        () => metadataHTML(r.metadata, nonce) + discoveryLinks + "</head>",
      )
      .replace(
        '<div id="root"></div>',
        () => `<div id="root">${body}</div><script id="colabb-public-page" type="application/json" nonce="${nonce}" data-path="${e(startPath)}">${json(payload)}</script>`,
      )
      .replace("<!--public-feed-->", () => opening
        ? opening.html + (opening.seed ? `<script type="application/json" nonce="${nonce}" id="public-feed-data">${opening.seed}</script>` : "")
        : "");
    const csp = String(res.getHeader("Content-Security-Policy") || "");
    res.set(
      "Content-Security-Policy",
      csp.replace("script-src 'self'", `script-src 'self' 'nonce-${nonce}'`),
    );
    res.vary("Cookie");
    res.vary("User-Agent");
    res
      .set({ "Cache-Control": "no-store", "X-Robots-Tag": r.metadata.robots })
      .status(r.status)
      .type("html")
      .send(html);
  });
  return router;
}
