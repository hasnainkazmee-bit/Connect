import { pool } from "./db.js";
import { escapeHTML as e } from "./shared/public-seo.js";
import { companyPath, paginationHTML, pageSize } from "./public-discovery.js";

type PublicNetworkPage = {
  title: string;
  description: string;
  content: string;
  image?: string;
  imageAlt?: string;
  imageWidth?: number;
  imageHeight?: number;
  type?: "CollectionPage" | "WebPage";
  entity?: Record<string, unknown>;
  published?: string;
  modified?: string;
  archive?: boolean;
  path?: string;
};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const summary = (text: string, length = 180) =>
  text.replace(/\s+/g, " ").trim().slice(0, length);
const iso = (value: Date | string) => new Date(value).toISOString();
const page = (
  title: string,
  description: string,
  body: string,
): PublicNetworkPage => ({
  title: `${title} | Colabb`,
  description: summary(description),
  type: "CollectionPage",
  content: `<section class="seo-page seo-discussions"><header class="seo-intro"><h1>${e(title)}</h1><p>${e(description)}</p></header>${body}</section>`,
});
const postPath = (post: any) =>
  `${companyPath({ username: post.company_username, slug: post.company_slug })}/posts/${post.id}`;
const companyURL = (row: any, origin: string) =>
  origin +
  companyPath({ username: row.company_username, slug: row.company_slug });
const author = (row: any, origin: string) => ({
  "@type": "Organization",
  "@id": companyURL(row, origin) + "#company",
  name: row.company_name,
  url: companyURL(row, origin),
});
const headline = (post: any) =>
  post.title || summary(post.body, 100) || `${post.company_name} update`;
const dateHTML = (date: Date | string) =>
  `<time datetime="${iso(date)}">${e(new Date(date).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" }))}</time>`;
const postCard = (post: any) =>
  `<article class="seo-company"><p><a href="${e(companyPath({ username: post.company_username, slug: post.company_slug }))}">${e(post.company_name)}</a>${post.community_name ? ` · <a href="/network/communities/${post.community_id}">${e(post.community_name)}</a>` : ""} · ${dateHTML(post.created_at)}</p><h2><a href="${postPath(post)}">${e(headline(post))}</a></h2><p class="seo-preserve">${e(post.body)}</p><a href="${postPath(post)}">Read the conversation →</a></article>`;
const publicPostsFrom = `FROM network_posts p JOIN companies co ON co.id=p.company_id
 LEFT JOIN network_communities comm ON comm.id=p.community_id
 WHERE NOT co.is_demo AND co.profile_archived_at IS NULL AND network_can_read_post(p.id,NULL,false)
 AND (p.community_id IS NULL OR comm.archived_at IS NULL)`;
const publicPosts = `SELECT p.id,p.title,p.body,p.created_at,p.updated_at,p.community_id,co.name AS company_name,co.username AS company_username,co.slug AS company_slug,comm.name AS community_name ${publicPostsFrom}`;

// Feed readers get the same anonymous scope as public HTML. Never attach a
// session or cache a feed across a later privacy/deletion change.
export async function publicNetworkFeed(origin: string) {
  const rows = (
    await pool.query(
      `${publicPosts} ORDER BY p.created_at DESC,p.id DESC LIMIT 50`,
    )
  ).rows;
  const xml = (value: unknown) =>
    e(
      String(value ?? "").replace(
        /[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu,
        "",
      ),
    );
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/">
<channel><title>Colabb public discussions</title><link>${xml(origin)}/network/posts</link><description>Public company updates and solar industry discussions on Colabb.</description><language>en-US</language><atom:link href="${xml(origin)}/network/feed.xml" rel="self" type="application/rss+xml"/>
${rows.map((post) => `<item><title>${xml(headline(post))}</title><link>${xml(origin + postPath(post))}</link><guid isPermaLink="true">${xml(origin + postPath(post))}</guid><pubDate>${new Date(post.created_at).toUTCString()}</pubDate><dc:creator>${xml(post.company_name)}</dc:creator><description>${xml(e(post.body || "Open the post to view the company’s media update."))}</description></item>`).join("\n")}
</channel></rss>`;
}
const listEntity = (
  rows: any[],
  origin: string,
  path: (r: any) => string,
  name: (r: any) => string,
  offset = 0,
) => ({
  "@type": "ItemList",
  numberOfItems: rows.length,
  itemListElement: rows.map((r, i) => ({
    "@type": "ListItem",
    position: offset + i + 1,
    name: name(r),
    url: origin + path(r),
  })),
});
const communityWhere = `FROM network_communities c JOIN companies co ON co.id=c.owner_company_id WHERE c.visibility='public' AND NOT c.is_demo AND NOT co.is_demo AND c.archived_at IS NULL AND co.profile_archived_at IS NULL`;
const rfpWhere = `FROM rfps r JOIN companies c ON c.id=r.company_id WHERE r.visibility='public' AND r.status<>'draft' AND NOT r.is_demo AND NOT c.is_demo AND c.profile_archived_at IS NULL`;

// Every query is anonymous, including when a signed-in visitor requests HTML.
// Do not let a member's session put private community content into search markup.
export async function publicNetworkPage(
  pathname: string,
  origin: string,
): Promise<PublicNetworkPage | null> {
  const suffix = pathname.match(/\/page\/([1-9]\d{0,4})$/);
  const base = suffix ? pathname.slice(0, -suffix[0].length) : pathname;
  const number = suffix ? Number(suffix[1]) : 1,
    offset = (number - 1) * pageSize;
  const parts = base.split("/").filter(Boolean);
  const [, area, id, subarea] = parts;
  const scopedPost = parts[0] !== "network" && area === "posts";
  if (
    (!scopedPost && parts[0] !== "network") ||
    parts.length > 4 ||
    (id && !uuid.test(id))
  )
    return null;
  if (area === "posts" && id && (!subarea || subarea === "comments")) {
    if (suffix && subarea !== "comments") return null;
    let username: string | null = null;
    if (scopedPost) {
      try {
        username = decodeURIComponent(parts[0]).toLowerCase();
      } catch {
        return null;
      }
    }
    const post = (
      await pool.query(
        `${publicPosts} AND p.id=$1
      AND ($2::text IS NULL OR co.username=$2 OR co.slug=$2 OR co.id::text=$2
        OR co.id=(SELECT company_id FROM company_username_history WHERE username=$2))`,
        [id, username],
      )
    ).rows[0];
    if (!post) return null;
    const [files, comments, count, likes] = await Promise.all([
      pool.query(
        `SELECT f.id,f.mime_type,f.width,f.height,f.created_at FROM network_post_files pf JOIN network_files f ON f.id=pf.file_id WHERE pf.post_id=$1 ORDER BY pf.sort_order`,
        [id],
      ),
      pool.query(
        `SELECT nc.id,nc.parent_id,nc.body,nc.created_at,nc.updated_at,u.name AS author_name,co.name AS company_name,co.username AS company_username,co.slug AS company_slug FROM network_comments nc JOIN users u ON u.id=nc.author_id LEFT JOIN companies co ON co.id=nc.company_id WHERE nc.post_id=$1 AND nc.deleted_at IS NULL AND co.profile_archived_at IS NULL AND co.is_demo IS NOT TRUE ORDER BY nc.sequence LIMIT $2 OFFSET $3`,
        [id, pageSize, offset],
      ),
      pool.query(
        `SELECT count(*)::int AS count FROM network_comments nc LEFT JOIN companies co ON co.id=nc.company_id WHERE nc.post_id=$1 AND nc.deleted_at IS NULL AND co.profile_archived_at IS NULL AND co.is_demo IS NOT TRUE`,
        [id],
      ),
      pool.query(
        `SELECT count(*)::int AS count FROM network_post_states WHERE post_id=$1 AND liked`,
        [id],
      ),
    ]);
    const total = count.rows[0].count;
    if (offset && offset >= total) return null;
    const url = origin + postPath(post);
    const media = files.rows
      .map((f) => {
        const contentUrl = `${origin}/api/network-v2/files/${f.id}`;
        return f.mime_type.startsWith("image/")
          ? {
              "@type": "ImageObject" as const,
              contentUrl: contentUrl + "?width=1080",
              url: contentUrl + "?width=1080",
              caption: headline(post),
              ...(f.width && f.height
                ? {
                    width: Math.min(f.width, 1080),
                    height: Math.round(f.height * Math.min(1, 1080 / f.width)),
                  }
                : {}),
            }
          : f.mime_type.startsWith("video/")
            ? {
                "@type": "VideoObject" as const,
                name: headline(post),
                description:
                  post.body || `Video shared by ${post.company_name}.`,
                contentUrl,
                thumbnailUrl: contentUrl + "?poster=1&width=1080",
                uploadDate: iso(post.created_at),
              }
            : null;
      })
      .filter((m): m is NonNullable<typeof m> => m !== null);
    const mediaHTML = media
      .map((m) =>
        m["@type"] === "ImageObject"
          ? `<img class="seo-post-media" src="${e(m.contentUrl)}" alt="${e(m.caption!)}"${m.width ? ` width="${m.width}" height="${m.height}"` : ""} loading="lazy"/>`
          : `<video class="seo-post-media" controls playsinline preload="none" poster="${e(m.thumbnailUrl!)}" src="${e(m.contentUrl)}" aria-label="${e(m.name!)}"></video>`,
      )
      .join("");
    const commentNodes = comments.rows.map((c) => ({
      "@type": "Comment",
      "@id": url + "#comment-" + c.id,
      url: url + "#comment-" + c.id,
      text: c.body,
      datePublished: iso(c.created_at),
      dateModified: iso(c.updated_at),
      author: {
        "@type": "Person",
        name: c.author_name,
        ...(c.company_name ? { affiliation: author(c, origin) } : {}),
      },
      parentItem: {
        "@id": c.parent_id ? url + "#comment-" + c.parent_id : url + "#post",
      },
    }));
    const result = page(
      headline(post) + (number > 1 ? ` — comments, page ${number}` : ""),
      summary(post.body) || `An update from ${post.company_name}.`,
      `${postCard(post)}${mediaHTML}<section class="seo-section"><h2>${total} ${total === 1 ? "comment" : "comments"}</h2>${comments.rows.map((c) => `<article id="comment-${c.id}"><p><strong>${e(c.author_name)}</strong>${c.company_name ? ` · <a href="${e(companyPath({ username: c.company_username, slug: c.company_slug }))}">${e(c.company_name)}</a>` : ""} · ${dateHTML(c.created_at)}</p>${c.parent_id ? `<a href="${postPath(post)}#comment-${c.parent_id}">In reply to a comment</a>` : ""}<p class="seo-preserve">${e(c.body)}</p></article>`).join("")}${paginationHTML(postPath(post) + "/comments", number, total).replaceAll(`href="${postPath(post)}/comments"`, `href="${postPath(post)}"`)}<p><a href="/signin">Sign in to join the conversation</a></p></section>`,
    );
    result.path =
      postPath(post) + (number > 1 ? `/comments/page/${number}` : "");
    result.type = "WebPage";
    result.published = iso(post.created_at);
    result.modified = iso(post.updated_at);
    result.archive = !!subarea;
    // Attachment-only posts without visible text, images or video do not meet
    // Google's discussion-content requirement. Keep their ordinary WebPage.
    if (post.body?.trim() || media.length)
      result.entity = {
        "@type": "DiscussionForumPosting",
        "@id": url + "#post",
        url,
        headline: headline(post),
        text: post.body,
        datePublished: result.published,
        dateModified: result.modified,
        author: author(post, origin),
        mainEntityOfPage: url,
        commentCount: total,
        comment: commentNodes,
        image: media.filter((m) => m["@type"] === "ImageObject"),
        video: media.filter((m) => m["@type"] === "VideoObject"),
        interactionStatistic: [
          {
            "@type": "InteractionCounter",
            interactionType: "https://schema.org/LikeAction",
            userInteractionCount: likes.rows[0].count,
          },
        ],
      };
    const lead = media[0];
    if (lead) {
      result.image =
        lead["@type"] === "ImageObject" ? lead.contentUrl : lead.thumbnailUrl;
      result.imageAlt = headline(post);
      if (lead["@type"] === "ImageObject") {
        result.imageWidth = lead.width;
        result.imageHeight = lead.height;
      }
    }
    return result;
  }
  if (scopedPost || parts.length > 3) return null;
  if (!area || (area === "posts" && !id) || (area === "companies" && id)) {
    if (!area && suffix) return null;
    let company: any;
    if (id) {
      company = (
        await pool.query(
          `SELECT name,username,slug FROM companies WHERE id=$1 AND NOT is_demo AND profile_archived_at IS NULL`,
          [id],
        )
      ).rows[0];
      if (!company) return null;
    }
    const clause = company
      ? " AND p.company_id=$1"
      : !area
        ? " AND p.community_id IS NULL"
        : "";
    const values = company ? [id] : [];
    const total = (
      await pool.query(
        `SELECT count(*)::int AS count ${publicPostsFrom}${clause}`,
        values,
      )
    ).rows[0].count;
    if (offset && offset >= total) return null;
    const posts = await pool.query(
      `${publicPosts}${clause} ORDER BY p.sequence DESC LIMIT ${pageSize} OFFSET ${offset}`,
      values,
    );
    const result = page(
      (company
        ? `${company.name} posts`
        : area
          ? "Solar industry posts and discussions"
          : "Colabb — the solar industry network") +
        (number > 1 ? ` — page ${number}` : ""),
      company
        ? `Public updates from ${company.name}. Explore their work and join the conversation.`
        : "Connect with solar installers, manufacturers, suppliers and developers. Share project updates, find companies, hire for solar jobs and explore industry discussions.",
      `<p><a href="/network/posts">Browse all discussions</a> · <a href="/network/communities">Explore communities</a> · <a href="/network/rfps">Explore RFPs</a> · <a href="/services">Find services</a></p>${posts.rows.map(postCard).join("")}${area ? paginationHTML(base, number, total) : ""}`,
    );
    result.entity = listEntity(
      posts.rows,
      origin,
      (p) => postPath(p),
      headline,
      offset,
    );
    result.archive = area === "posts" || !!suffix;
    return result;
  }
  if (area === "communities") {
    const communities = await pool.query(
      `SELECT c.id,c.name,c.description,c.created_at,c.updated_at,co.name AS company_name,co.username AS company_username,co.slug AS company_slug ${communityWhere} AND ($1::uuid IS NULL OR c.id=$1) ORDER BY c.sequence DESC LIMIT ${pageSize} OFFSET ${id ? 0 : offset}`,
      [id || null],
    );
    if (id) {
      const c = communities.rows[0];
      if (!c) return null;
      const total = (
        await pool.query(
          `SELECT count(*)::int AS count ${publicPostsFrom} AND p.community_id=$1`,
          [id],
        )
      ).rows[0].count;
      if (offset && offset >= total) return null;
      const posts = await pool.query(
        `${publicPosts} AND p.community_id=$1 ORDER BY p.sequence DESC LIMIT ${pageSize} OFFSET ${offset}`,
        [id],
      );
      const result = page(
        c.name + (number > 1 ? ` — page ${number}` : ""),
        c.description || `A public community hosted by ${c.company_name}.`,
        `<p>Hosted by <a href="${e(companyPath({ username: c.company_username, slug: c.company_slug }))}">${e(c.company_name)}</a></p>${posts.rows.map(postCard).join("")}${paginationHTML(base, number, total)}`,
      );
      result.entity = listEntity(
        posts.rows,
        origin,
        (p) => postPath(p),
        headline,
        offset,
      );
      result.archive = !!suffix;
      return result;
    }
    const total = (
      await pool.query(`SELECT count(*)::int AS count ${communityWhere}`)
    ).rows[0].count;
    if (offset && offset >= total) return null;
    const result = page(
      "Solar industry communities" + (number > 1 ? ` — page ${number}` : ""),
      "Read public discussions about solar equipment, projects and industry knowledge. Sign up to join a community and take part.",
      communities.rows
        .map(
          (c) =>
            `<article class="seo-company"><h2><a href="/network/communities/${c.id}">${e(c.name)}</a></h2><p>${e(c.description)}</p><p>Hosted by ${e(c.company_name)}</p></article>`,
        )
        .join("") + paginationHTML(base, number, total),
    );
    result.entity = listEntity(
      communities.rows,
      origin,
      (c) => `/network/communities/${c.id}`,
      (c) => c.name,
      offset,
    );
    result.archive = !!suffix;
    return result;
  }
  if (area === "rfps") {
    if (id && suffix) return null;
    const rfps = await pool.query(
      `SELECT r.id,r.brief,r.status,r.created_at,r.updated_at,c.name AS company_name,c.username AS company_username,c.slug AS company_slug ${rfpWhere} AND ($1::uuid IS NULL OR r.id=$1) ORDER BY r.updated_at DESC,r.id LIMIT ${pageSize} OFFSET ${offset}`,
      [id || null],
    );
    const cards = rfps.rows
      .map(
        (r) =>
          `<article class="seo-company"><h2><a href="/network/rfps/${r.id}">${e(r.brief.title)}</a></h2><p>${e(r.company_name)} · ${e(r.brief.site)}</p><p>${e(r.brief.description)}</p><p>Scope: ${e((r.brief.scope || []).join(", "))}</p><p>Proposal deadline: ${e(r.brief.deadline || "Not specified")}</p></article>`,
      )
      .join("");
    if (id) {
      const r = rfps.rows[0];
      if (!r) return null;
      const result = page(
        r.brief.title,
        r.brief.description || `A public project from ${r.company_name}.`,
        cards,
      );
      result.type = "WebPage";
      result.entity = {
        "@type": "CreativeWork",
        name: r.brief.title,
        text: r.brief.description,
        url: origin + base,
        genre: "Request for proposals",
        datePublished: iso(r.created_at),
        dateModified: iso(r.updated_at),
        author: author(r, origin),
      };
      return result;
    }
    const total = (
      await pool.query(`SELECT count(*)::int AS count ${rfpWhere}`)
    ).rows[0].count;
    if (offset && offset >= total) return null;
    const result = page(
      "Solar project RFPs" + (number > 1 ? ` — page ${number}` : ""),
      "Explore public project briefs and requirements. Sign up to submit a proposal or post your own RFP.",
      cards + paginationHTML(base, number, total),
    );
    result.entity = listEntity(
      rfps.rows,
      origin,
      (r) => `/network/rfps/${r.id}`,
      (r) => r.brief.title,
      offset,
    );
    result.archive = !!suffix;
    return result;
  }
  return null;
}

export async function publicNetworkSitemap(): Promise<
  { path: string; modified?: string }[]
> {
  const [posts, communities, rfps] = await Promise.all([
    pool.query(
      `SELECT p.id,co.username AS company_username,co.slug AS company_slug,GREATEST(p.updated_at,COALESCE((SELECT max(updated_at) FROM network_comments WHERE post_id=p.id),p.updated_at)) AS modified ${publicPostsFrom} ORDER BY p.sequence`,
    ),
    pool.query(
      `SELECT c.id,GREATEST(c.updated_at,COALESCE((SELECT max(p.updated_at) FROM network_posts p WHERE p.community_id=c.id AND p.status='published' AND NOT p.is_demo),c.updated_at)) AS modified ${communityWhere}`,
    ),
    pool.query(`SELECT r.id,r.updated_at AS modified ${rfpWhere}`),
  ]);
  return [
    ...posts.rows.map((r) => ({
      path: postPath(r),
      modified: iso(r.modified),
    })),
    ...communities.rows.map((r) => ({
      path: `/network/communities/${r.id}`,
      modified: iso(r.modified),
    })),
    ...rfps.rows.map((r) => ({
      path: `/network/rfps/${r.id}`,
      modified: iso(r.modified),
    })),
  ];
}
