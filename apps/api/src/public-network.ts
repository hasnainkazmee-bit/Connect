import { pool } from "./db.js";
import { escapeHTML as e } from "./shared/public-seo.js";

type PublicNetworkPage = {
  title: string;
  description: string;
  content: string;
  image?: string;
  imageAlt?: string;
};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const summary = (text: string, length = 180) =>
  text.replace(/\s+/g, " ").trim().slice(0, length);
const page = (
  title: string,
  description: string,
  body: string,
): PublicNetworkPage => ({
  title: `${title} | Colabb`,
  description: summary(description),
  content: `<section class="seo-page"><header class="seo-intro"><h1>${e(title)}</h1><p>${e(description)}</p></header>${body}</section>`,
});
const postCard = (post: any) =>
  `<article class="seo-company"><p>${e(post.company_name)}${post.community_name ? ` · ${e(post.community_name)}` : ""}</p><h2><a href="/network/posts/${e(post.id)}">${e(post.title || summary(post.body, 100) || "Company update")}</a></h2><p style="white-space:pre-wrap">${e(post.body)}</p><a href="/network/posts/${e(post.id)}">Read the conversation →</a></article>`;
const publicPosts = `SELECT p.id,p.title,p.body,p.created_at,co.name AS company_name,comm.name AS community_name
  FROM network_posts p JOIN companies co ON co.id=p.company_id
  LEFT JOIN network_communities comm ON comm.id=p.community_id
  WHERE co.profile_archived_at IS NULL AND network_can_read_post(p.id,NULL,false)`;

// These snapshots never use session identity. Search engines and link previews
// receive the same public records as a visitor, even when fetched by a member.
export async function publicNetworkPage(
  pathname: string,
  origin: string,
): Promise<PublicNetworkPage | null> {
  const parts = pathname.split("/").filter(Boolean);
  if (parts[0] !== "network") return null;
  const [, area, id] = parts;
  if (parts.length > 3 || (id && !uuid.test(id))) return null;
  if (!area || (area === "posts" && id) || (area === "companies" && id)) {
    if (id && area === "companies") {
      const company = await pool.query(
        "SELECT name FROM companies WHERE id=$1 AND NOT is_demo AND profile_archived_at IS NULL",
        [id],
      );
      if (!company.rows[0]) return null;
      const posts = await pool.query(
        `${publicPosts} AND p.company_id=$1 AND p.community_id IS NULL ORDER BY p.sequence DESC LIMIT 24`,
        [id],
      );
      return page(
        `${company.rows[0].name} posts`,
        `Public updates from ${company.rows[0].name}. Sign up to follow, comment and share.`,
        posts.rows.map(postCard).join(""),
      );
    }
    if (id) {
      const result = await pool.query(`${publicPosts} AND p.id=$1`, [id]);
      const post = result.rows[0];
      if (!post) return null;
      const resultPage = page(
        post.title || `${post.company_name} on Colabb`,
        summary(post.body) || `Read this update from ${post.company_name}.`,
        postCard(post),
      );
      const media = await pool.query(
        `SELECT f.id FROM network_post_files pf JOIN network_files f ON f.id=pf.file_id WHERE pf.post_id=$1 AND f.mime_type LIKE 'image/%' ORDER BY pf.sort_order LIMIT 1`,
        [id],
      );
      if (media.rows[0]) {
        resultPage.image = `${origin}/api/network-v2/files/${media.rows[0].id}?width=1200`;
        resultPage.imageAlt = post.title || `Post from ${post.company_name}`;
      }
      return resultPage;
    }
    const posts = await pool.query(
      `${publicPosts} AND p.community_id IS NULL ORDER BY p.sequence DESC LIMIT 24`,
    );
    return page(
      "Company posts and communities",
      "Explore public updates from solar companies. Read conversations, discover communities and sign up when you are ready to join in.",
      `<p><a href="/network/communities">Explore communities</a> · <a href="/network/rfps">Explore RFPs</a></p>${posts.rows.map(postCard).join("")}`,
    );
  }
  if (area === "communities") {
    const communities = await pool.query(
      `SELECT c.id,c.name,c.description,co.name AS company_name FROM network_communities c JOIN companies co ON co.id=c.owner_company_id WHERE c.visibility='public' AND NOT c.is_demo AND c.archived_at IS NULL AND co.profile_archived_at IS NULL AND ($1::uuid IS NULL OR c.id=$1) ORDER BY c.sequence DESC LIMIT 24`,
      [id || null],
    );
    if (id) {
      const community = communities.rows[0];
      if (!community) return null;
      const posts = await pool.query(
        `${publicPosts} AND p.community_id=$1 ORDER BY p.sequence DESC LIMIT 24`,
        [id],
      );
      return page(
        community.name,
        community.description ||
          `A public community hosted by ${community.company_name}.`,
        posts.rows.map(postCard).join(""),
      );
    }
    return page(
      "Solar industry communities",
      "Read public discussions about solar equipment, projects and industry knowledge. Sign up to join a community and take part.",
      communities.rows
        .map(
          (c) =>
            `<article class="seo-company"><h2><a href="/network/communities/${e(c.id)}">${e(c.name)}</a></h2><p>${e(c.description)}</p><p>Hosted by ${e(c.company_name)}</p></article>`,
        )
        .join(""),
    );
  }
  if (area === "rfps") {
    const rfps = await pool.query(
      `SELECT r.id,r.brief,c.name AS company_name FROM rfps r JOIN companies c ON c.id=r.company_id WHERE r.visibility='public' AND r.status<>'draft' AND NOT r.is_demo AND c.profile_archived_at IS NULL AND ($1::uuid IS NULL OR r.id=$1) ORDER BY r.updated_at DESC,r.id LIMIT 24`,
      [id || null],
    );
    const cards = rfps.rows
      .map(
        (r) =>
          `<article class="seo-company"><h2><a href="/network/rfps/${e(r.id)}">${e(r.brief.title)}</a></h2><p>${e(r.company_name)} · ${e(r.brief.site)}</p><p>${e(r.brief.description)}</p><p>Scope: ${e(r.brief.scope.join(", "))}</p><p>Proposal deadline: ${e(r.brief.deadline)}</p></article>`,
      )
      .join("");
    if (id) {
      const rfp = rfps.rows[0];
      return rfp
        ? page(
            rfp.brief.title,
            rfp.brief.description ||
              `A public project from ${rfp.company_name}.`,
            cards,
          )
        : null;
    }
    return page(
      "Solar project RFPs",
      "Explore public project briefs and requirements. Sign up to submit a proposal or post your own RFP.",
      cards,
    );
  }
  return null;
}
