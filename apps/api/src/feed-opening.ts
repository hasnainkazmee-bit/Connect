import { publicPreview } from "./network-media.js";
import { companyContentPath } from "./shared/content-paths.js";
import { escapeHTML as e } from "./shared/public-seo.js";

type GuestPost = {
  id: string;
  title: string;
  body: string;
  created_at: string;
  author: { name: string };
  company: { id: string; username?: string; slug?: string; name: string; logo_url?: string };
  media_format: string;
  files: { id: string; mime_type: string; width?: number; height?: number }[];
  reaction_count: number;
  comment_count: number;
  project?: { id: string; name: string };
};
type Community = { id: string; name: string; description: string };

const icon = (id: string) => `<svg width="18" height="18" aria-hidden="true"><use href="#first-${id}"/></svg>`;
const signIn = (to: string) => "/signin?" + new URLSearchParams({ returnTo: to });
const shortDate = (input: string) =>
  new Date(input).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

function firstMedia(post: GuestPost) {
  return post.files.find(f => f.mime_type.startsWith("image/")) ||
    post.files.find(f => f.mime_type.startsWith("video/"));
}

function card(post: GuestPost, index: number, preview: string) {
  const company = post.company;
  const username = company.username || company.slug;
  const companyUrl = username ? "/" + encodeURIComponent(username) : "/company/" + encodeURIComponent(company.id);
  const href = e(companyContentPath(company, "posts", post.id));
  // Native lazy loading can fetch several screens ahead. Only the first
  // post needs to compete for bandwidth before the app is ready.
  const source = index === 0 ? "src" : "data-feed-src";
  const logo = company.logo_url && /^\/(?:api\/company-assets\/|assets\/|brand\/)/.test(company.logo_url)
    ? `<img width="40" height="40" alt="" ${source}="${e(company.logo_url)}" decoding="async">`
    : e(company.name.charAt(0));
  const media = post.files.filter(f => /^(image|video)\//.test(f.mime_type));
  const file = firstMedia(post);
  let picture = "";
  if (file) {
    const video = file.mime_type.startsWith("video/");
    const aspect = video ? (file.width && file.height ? file.width / file.height : 16 / 9)
      : ({ "1:1": 1, "3:4": .75, "1.91:1": 1.91 } as Record<string, number>)[post.media_format] || .8;
    const src = "/api/network-v2/files/" + encodeURIComponent(file.id) + (video ? "?poster=1&amp;width=640" : "?width=640");
    const mark = video ? icon("play") : media.length > 1 ? `1 / ${media.length}` : "";
    const background = preview ? ";background-image:url(" + preview + ")" : "";
    picture = `<a class="first-media" style="aspect-ratio:${Number(aspect)}${background}" href="${href}" aria-label="Open ${video ? "video" : "post"} by ${e(company.name)}">
      <img ${source}="${src}" alt="" fetchpriority="${index || preview ? "low" : "high"}" decoding="async">
      ${mark ? `<span>${mark}</span>` : ""}
    </a>`;
  }
  const title = post.title || post.project?.name;
  return `<article class="first-panel first-post">
    <div class="first-by"><a class="first-logo" href="${e(companyUrl)}" tabindex="-1" aria-hidden="true">${logo}</a>
      <div><a href="${e(companyUrl)}">${e(company.name)}</a><small>${e(post.author.name)} · ${shortDate(post.created_at)}</small></div>
      <a class="first-open" href="${href}" aria-label="Open post">${icon("more")}</a>
    </div>
    <a href="${href}" class="first-caption">${title ? `<strong>${e(title)}</strong>` : ""}${e(post.body.slice(0, 480))}</a>
    ${picture}
    <div class="first-actions">
      <a href="${signIn(href)}" aria-label="Sign in to like">${icon("heart")}${Number(post.reaction_count)}</a>
      <a href="${href}?comments=1" aria-label="Read comments">${icon("comment")}${Number(post.comment_count)}</a>
      <a href="${signIn(href)}" aria-label="Sign in to save">${icon("saved")}</a>
    </div>
    <a class="first-replies" href="${href}?comments=1">${post.comment_count === 0 ? 'Be the first to comment' :
      post.comment_count === 1 ? "View 1 comment" : "View all " + Number(post.comment_count) + " comments"}</a>
  </article>`;
}

function render(posts: GuestPost[], communities: Community[], preview: string) {
  const nav = `<nav class="first-nav" aria-label="Main navigation">
    <a href="/jobs">${icon("jobs")}Jobs</a><a href="${signIn("/jobs/mine")}">${icon("mine")}My jobs</a>
    <a href="/network" aria-label="Home" aria-current="page">${icon("home")}</a>
    <a href="/providers">${icon("companies")}Companies</a><a href="${signIn("/inbox")}">${icon("inbox")}Inbox</a></nav>`;
  const groups = communities.slice(0, 4).map(group => `<a href="/network/communities/${encodeURIComponent(group.id)}">${icon("people")}<span>${e(group.name)}<small>${e(group.description?.slice(0, 132))}</small></span></a>`).join("");
  return `<div class="first-screen">
    <header><a href="/network" class="first-brand" aria-label="Colabb home">${icon("logo")}<span>BETA</span></a>
      ${nav}
      <div class="first-auth"><a href="${signIn("/jobs/new")}">${icon("new")}Post a job</a><a class="first-button" href="/signin">Sign in</a></div>
    </header>
    <div class="first-body">
      <aside class="first-panel first-left">
        <nav aria-label="Network sections">
          <a href="/network" aria-current="page">${icon("feed")}Feed</a>
          <a href="/network/rfps">${icon("rfps")}RFPs</a>
          <a href="/network/communities">${icon("communities")}Communities</a>
          <a href="${signIn("/network/saved")}">${icon("saved")}Saved posts</a>
        </nav>
        <div class="first-groups"><b>Explore communities</b>${groups}</div>
        <div class="first-bottom"><a href="${signIn("/network/drafts")}">${icon("draft")}Drafts</a><a href="${signIn("/network/notifications")}">${icon("bell")}Notifications</a></div>
      </aside>
      <main class="first-stream" aria-label="Public feed">
        <a class="first-panel first-share" href="${signIn("/network/compose")}"><span>Share an update, ask a question…</span>${icon("photo")}</a>
        <nav class="first-tabs" aria-label="Feed"><a href="/network" aria-current="page">Business</a><a href="/network#professionals">Professionals</a></nav>
        ${posts.slice(0, 4).map((post, i) => card(post, i, i ? "" : preview)).join("")}
        <a class="first-more" href="/network/posts">Browse all discussions →</a>
      </main>
      <aside class="first-right">
        <section class="first-panel"><h2>Be part of the conversation.</h2>
          <p>Share your work, follow solar companies and meet your next project partner.</p>
          <a class="first-button" href="/signup">Sign up</a>
          <a class="first-more" href="/signin">Already a member? Sign in</a>
        </section>
        <section class="first-panel"><h2>Community conversations</h2>${groups}
          <a class="first-more" href="/network/communities">Explore communities →</a>
        </section>
        <div class="first-aux"><a href="/network/posts">Browse discussions</a><a href="/providers/types">Company types</a>
          <a href="/guides">Solar guides</a><a href="/our-story">About Colabb</a><a href="/help">Help &amp; support</a></div>
      </aside>
    </div>
  </div>`;
}

// Only the anonymous API may supply public HTML. Never forward request cookies,
// cache snapshots across requests, or wait on a struggling upstream to open the app.
export async function publicFeedOpening() {
  const origin = process.env.JOBS_SERVICE_URL || "http://127.0.0.1:4201";
  const signal = AbortSignal.timeout(200);
  async function read(path: string) {
    const response = await fetch(new URL("/network-v2/" + path, origin), {
      signal, credentials: "omit", redirect: "error",
    });
    if (!response.ok) throw new Error("Public feed unavailable");
    return response.json();
  }
  try {
    const [bootstrap, posts] = await Promise.all([read("bootstrap"), read("posts?limit=20")]);
    if (bootstrap.viewer?.id !== null || bootstrap.viewer.company !== null ||
        posts.viewer_id !== null || posts.viewer_company_id !== null ||
        !posts.items?.length || posts.items.some((p: GuestPost) => !p.company)) return null;
    const file = firstMedia(posts.items[0]);
    const preview = file ? await publicPreview(file.id, signal) : "";
    const html = render(posts.items, bootstrap.communities, preview);
    // Bound document size even if the first page includes many long project briefs.
    const seed = JSON.stringify({ bootstrap, posts });
    return { html, seed: seed.length < 98000 ? seed.replaceAll("<", "\\u003c") : null };
  } catch {
    return null;
  }
}
