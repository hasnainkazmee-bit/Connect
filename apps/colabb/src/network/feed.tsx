import { ReferralBadge } from "../referral-badge";
import { WorkCarousel } from "../company-work";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  ArrowUpRight,
  Bookmark,
  Heart,
  ImagePlus,
  MessageCircle,
  MoreHorizontal,
  Pencil,
  Flag,
  EyeOff,
  Trash2,
  Check,
  RotateCcw,
  FilePlus2,
  Plus,
  ArrowRight,
  MapPin,
  CalendarDays,
  LoaderCircle,
  X,
} from "lucide-react";
import { useApp } from "../context";
import { ShareButton } from "../share-link";
import { Avatar, MemberName } from "../identity";
import { api } from "../api";
import type { RfpRecord } from "../../../api/src/shared/rfp";
import { networkApi, networkError, networkPost, networkTime } from "./client";
import { CompanyLogo, NetworkState, companyPath, postPath } from "./common";
import { MentionText } from "./mentions";
import { NetworkMedia } from "./media";
import { PostComments } from "./comments";
import { useInfinitePosts } from "./infinite-posts";
import {
  FeedCompanyRecommendations,
  useRecommendationPosition,
} from "./recommendations";
import type {
  NetworkAttachment,
  NetworkBootstrap,
  NetworkCompany,
  NetworkList,
  NetworkPost as Post,
} from "./types";
export type PostActions = {
  onPost: (id: string, company?: NetworkCompany | null) => void;
  onComments?: (id: string, company?: NetworkCompany | null) => void;
  onFile: (file: NetworkAttachment) => void;
  onNavigate: (path: string) => void;
  onChanged?: () => void;
  onRequireAccount?: (returnTo?: string) => void;
  // Optional adapters let public product examples use the real UI without API writes.
  onState?: (
    id: string,
    action: string,
    value: boolean | string,
  ) => Promise<void>;
  fileUrl?: (file: NetworkAttachment) => string;
};
export function NetworkPostCard({
  post: initial,
  actions,
  detail = false,
  presentation = "feed",
  onDismiss,
  onUpdated,
  viewer,
  children,
}: {
  post: Post;
  actions: PostActions;
  detail?: boolean;
  presentation?: "feed" | "viewer";
  onDismiss?: () => void;
  children?: ReactNode;
  onUpdated?: (post: Post) => void;
  viewer?: NetworkBootstrap["viewer"];
}) {
  const [post, setPost] = useState(initial),
    [menu, setMenu] = useState(false),
    [busy, setBusy] = useState(""),
    [error, setError] = useState(""),
    [hidden, setHidden] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [commentFocus, setCommentFocus] = useState(0);
  const commentButton = useRef<HTMLButtonElement>(null);
  async function openComments() {
    if (
      commentButton.current &&
      document.fullscreenElement?.contains(commentButton.current)
    ) {
      try {
        await document.exitFullscreen();
      } catch {}
    }
    if (!detail && viewer) {
      setCommentsOpen(true);
      setCommentFocus((n) => n + 1);
    } else (actions.onComments || actions.onPost)(post.id, post.company);
  }
  const menuRef = useRef<HTMLDivElement>(null);
  const currentPost = useRef(post);
  currentPost.current = post;
  useEffect(() => setPost(initial), [initial]);
  useEffect(() => {
    if (!menu) return;
    const close = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenu(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenu(false);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [menu]);
  async function state(action: string, value: boolean | string) {
    if (actions.onRequireAccount) {
      actions.onRequireAccount(postPath(post.id, post.company));
      return;
    }
    setBusy(action);
    setError("");
    try {
      if (actions.onState) await actions.onState(post.id, action, value);
      else await networkPost(`/posts/${post.id}/state`, { action, value });
      if (action === "hide") {
        setHidden(!!value);
      }
      const latest = currentPost.current;
      let next = latest;
      if (action === "like")
        next = {
          ...latest,
          liked: !!value,
          reaction_count: Math.max(0, latest.reaction_count + (value ? 1 : -1)),
        };
      if (action === "save") next = { ...latest, saved: !!value };
      if (action === "comments")
        next = {
          ...latest,
          comments_open: !!value,
          can_comment: !!value,
          version: latest.version + 1,
        };
      if (action === "sourcing")
        next = {
          ...latest,
          sourcing_status: value as Post["sourcing_status"],
          version: latest.version + 1,
        };
      setPost(next);
      onUpdated?.(next);
      if (action === "hide" && value) onDismiss?.();
      setMenu(false);
    } catch (e) {
      setError(networkError(e));
    } finally {
      setBusy("");
    }
  }
  const hasVideo = post.files?.some((file) =>
    file.mime_type.startsWith("video/"),
  );
  const reactions = (
    <div
      className={
        hasVideo
          ? "nw-video-social"
          : `nw-reactions${detail && post.community_id ? " nw-community-reactions" : ""}`
      }
      aria-label="Post actions"
    >
      <button
        aria-label={post.liked ? "Unlike post" : "Like post"}
        aria-pressed={post.liked}
        disabled={!!busy}
        onClick={() => state("like", !post.liked)}
      >
        <Heart size={21} fill={post.liked ? "currentColor" : "none"} />
        <span className="nw-reaction-total">{post.reaction_count}</span>
      </button>
      <button
        aria-label={
          post.comment_count > 0
            ? `Read ${post.comment_count} ${post.comment_count === 1 ? "comment" : "comments"}`
            : "Read comments"
        }
        aria-expanded={!detail && viewer ? commentsOpen : undefined}
        aria-controls={commentsOpen ? `comments-${post.id}` : undefined}
        onClick={(event) => {
          commentButton.current = event.currentTarget;
          openComments();
        }}
      >
        <MessageCircle size={21} />
        {
          <span className="nw-comment-total" aria-hidden="true">
            {post.comment_count}
          </span>
        }
      </button>
      {!actions.onState && (
        <ShareButton
          path={postPath(post.id, post.company)}
          title={post.title || `Post from ${post.company?.name || post.author.name}`}
          label="Share post"
          className="nw-share-post"
          iconOnly
          copyOnDesktop={presentation === "viewer"}
        />
      )}
      <button
        aria-label={post.saved ? "Unsave post" : "Save post"}
        aria-pressed={post.saved}
        disabled={!!busy}
        onClick={() => state("save", !post.saved)}
      >
        <Bookmark size={21} fill={post.saved ? "currentColor" : "none"} />
      </button>
    </div>
  );
  if (hidden)
    return (
      <div className="nw-hidden">
        <span>Post hidden from your feed.</span>
        <button onClick={() => state("hide", false)} disabled={!!busy}>
          Undo
        </button>
      </div>
    );
  const authorPath = post.company ? companyPath(post.company) : post.author.profile_url;
  const authorName = post.company?.name || post.author.name;
  const picture = post.company ? <CompanyLogo company={post.company} /> :
    <Avatar name={authorName} imageUrl={post.author.avatar_url} className="nw-person-avatar" />;
  const author = (
    <header className="nw-post-author">
      {authorPath ? (
        <Link to={authorPath} aria-label={`Open ${authorName}`}>{picture}</Link>
      ) : picture}
      <div>
        {authorPath ? (
          <Link className="nw-author" to={authorPath}>
            {authorName}{post.company && <ReferralBadge tier={post.company.referral_tier} compact />}
          </Link>
        ) : <strong className="nw-author">{authorName}</strong>}
        <p>
          {post.company ? <MemberName person={post.author} /> :
            post.author.username ? `@${post.author.username}` : "Only me"}
          <span> · </span>
          <time dateTime={post.created_at}>{networkTime(post.created_at)}</time>
          {post.updated_at && post.updated_at !== post.created_at && (
            <span> · Edited</span>
          )}
        </p>
      </div>
      <div className="nw-post-menu" ref={menuRef}>
        <button
          className="nw-icon"
          onClick={() => setMenu((v) => !v)}
          aria-label="Post options"
          aria-expanded={menu}
        >
          <MoreHorizontal size={20} />
        </button>
        {menu && (
          <div className="nw-menu" role="menu">
            {post.can_edit && (
              <>
                <button
                  role="menuitem"
                  onClick={() => actions.onNavigate(`/posts/${post.id}/edit`)}
                >
                  <Pencil size={16} />
                  Edit post
                </button>
                <button
                  role="menuitem"
                  disabled={!!busy}
                  onClick={() => state("comments", !post.comments_open)}
                >
                  <MessageCircle size={16} />
                  {post.comments_open
                    ? "Turn off comments"
                    : "Turn on comments"}
                </button>
                {["sourcing", "available"].includes(post.kind) && (
                  <button
                    role="menuitem"
                    disabled={!!busy}
                    onClick={() =>
                      state(
                        "sourcing",
                        post.sourcing_status === "open"
                          ? post.kind === "sourcing"
                            ? "sourced"
                            : "unavailable"
                          : "open",
                      )
                    }
                  >
                    <Check size={16} />
                    {post.sourcing_status === "open"
                      ? post.kind === "sourcing"
                        ? "Mark as sourced"
                        : "Mark unavailable"
                      : "Reopen request"}
                  </button>
                )}
              </>
            )}
            {post.can_delete && (
              <button
                role="menuitem"
                onClick={() => actions.onNavigate(`/posts/${post.id}/delete`)}
              >
                <Trash2 size={16} />
                Delete post
              </button>
            )}
            {!post.can_edit && (
              <>
                <button
                  role="menuitem"
                  disabled={!!busy}
                  onClick={() => state("hide", true)}
                >
                  <EyeOff size={16} />
                  Hide this post
                </button>
                <button
                  role="menuitem"
                  onClick={() => actions.onNavigate(`/posts/${post.id}/report`)}
                >
                  <Flag size={16} />
                  Report post
                </button>
              </>
            )}
          </div>
        )}
      </div>
      {presentation === "viewer" && onDismiss && (
        <button
          type="button"
          className="company-dialog-close"
          aria-label="Close post"
          onClick={onDismiss}
          autoFocus
        >
          <X size={20} />
        </button>
      )}
    </header>
  );
  const copy = (
    <>
      {post.community_id && (
        <div className="nw-post-community">
          {" "}
          {post.community_id && (
            <button
              className="nw-community-label"
              onClick={() =>
                actions.onNavigate(`/communities/${post.community_id}`)
              }
            >
              {post.community_name}
              {post.topic_label ? ` · ${post.topic_label}` : ""}
              <ArrowUpRight size={13} />
            </button>
          )}
        </div>
      )}
      <div className="nw-post-copy">
        {post.post_type_label && (
          <span className="nw-badge">{post.post_type_label}</span>
        )}
        {post.title &&
          (detail ? (
            <h1>{post.title}</h1>
          ) : (
            <button
              className="nw-post-title"
              onClick={() => actions.onPost(post.id, post.company)}
            >
              {post.title}
            </button>
          ))}
        <p className="nw-post-body">
          <MentionText text={post.body} mentions={post.mentions} />
        </p>
        {post.answers?.length > 0 && (
          <dl className="nw-post-facts">
            {post.answers
              .filter((a) => String(a.value).trim())
              .map((a) => (
                <div key={a.field_id}>
                  <dt>{a.label}</dt>
                  <dd>
                    {a.value}
                    {a.unit ? ` ${a.unit}` : ""}
                  </dd>
                </div>
              ))}
          </dl>
        )}
        {post.sourcing_status !== "open" && (
          <span className="nw-badge">
            <Check size={13} />
            {post.sourcing_status === "sourced"
              ? "Sourced"
              : "No longer available"}
          </span>
        )}
      </div>
    </>
  );
  const media = (
    <>
      <NetworkMedia
        files={(post.files || []).filter((file) =>
          file.mime_type.startsWith("image/"),
        )}
        format={post.media_format}
        onOpen={actions.onFile}
        fileUrl={actions.fileUrl}
        onOpenPost={
          detail ? undefined : () => actions.onPost(post.id, post.company)
        }
      />
      <NetworkMedia
        files={(post.files || []).filter(
          (file) => !file.mime_type.startsWith("image/"),
        )}
        videoActions={hasVideo ? reactions : undefined}
        format={post.media_format}
        onOpen={actions.onFile}
        fileUrl={actions.fileUrl}
        onOpenPost={
          detail ? undefined : () => actions.onPost(post.id, post.company)
        }
      />
    </>
  );
  const footer = (
    <>
      {(!hasVideo || error) && (
        <footer className="nw-post-footer">
          {!hasVideo && reactions}
          {!hasVideo && !detail && !commentsOpen && (
            <button className="nw-comment-count" onClick={openComments}>
              {post.comment_count
                ? `View ${post.comment_count === 1 ? "1 comment" : `all ${post.comment_count} comments`}`
                : post.comments_open
                  ? "Be the first to comment"
                  : "Comments are turned off"}
            </button>
          )}
          {error && (
            <p className="nw-error" role="alert">
              {error}
            </p>
          )}
        </footer>
      )}
    </>
  );
  if (presentation === "viewer") {
    const hasMedia = post.files?.some((file) =>
      /^(image|video)\//.test(file.mime_type),
    );
    return (
      <article
        className={`nw-post nw-post-detail nw-post-viewer${hasMedia ? " has-media" : ""}`}
        aria-label={`Post from ${post.company?.name || post.author.name}`}
      >
        <div className="nw-viewer-header">
          {author}
          {copy}
        </div>
        {hasMedia && <div className="nw-viewer-media">{media}</div>}
        {!hasMedia && media}
        {footer}
        <div className="nw-viewer-comments">{children}</div>
      </article>
    );
  }
  return (
    <article
      className={`nw-post ${detail ? "nw-post-detail" : ""} ${!post.community_id ? "nw-company-post" : "nw-community-post"}`}
      aria-label={`Post from ${post.company?.name || post.author.name}`}
    >
      {author}
      {copy}
      {media}
      {footer}
      {!detail && viewer && commentsOpen && (
        <PostComments
          key={`${post.id}:${viewer.company?.id || "none"}`}
          post={post}
          viewer={viewer}
          inline
          focusRequest={commentFocus}
          onNavigate={actions.onNavigate}
          onRequireAccount={actions.onRequireAccount}
          onCountChange={(delta) =>
            setPost((current) => ({
              ...current,
              comment_count: Math.max(0, current.comment_count + delta),
            }))
          }
          onClose={() => {
            setCommentsOpen(false);
            commentButton.current?.focus({ preventScroll: true });
          }}
        />
      )}
      {children}
    </article>
  );
}
export function NetworkFeed({
  bootstrap,
  mode = "all",
  companyId,
  revision,
  actions,
  onCompose,
}: {
  bootstrap: NetworkBootstrap;
  mode?: "all" | "saved";
  companyId?: string;
  revision: number;
  actions: PostActions;
  onCompose: (personal?: boolean) => void;
}) {
  const location = useLocation(), navigate = useNavigate();
  const feed = !companyId && mode === "all";
  const professionals = feed && location.hash === "#professionals";
  const following = feed && !professionals && !!bootstrap.viewer.id && location.hash === "#following";
  const selectFeed = (hash: string) => navigate({pathname: location.pathname, search: location.search, hash},
    {replace: true, state: location.state});
  const viewer = bootstrap.viewer;
  const personal = professionals || (!companyId && !!viewer.id && !viewer.can_publish);
  const suggestedAfter = useRecommendationPosition();
  const query = new URLSearchParams({
    limit: "20",
    ...(mode === "saved" ? { saved: "true" } : {}),
    ...(companyId ? { company_id: companyId } : {}),
    ...(professionals ? {feed: "professionals"} : {}),
    ...(following
      ? { following: "true" }
      : {}),
  }).toString();
  const { posts, nextCursor, loading, more, error, load, sentinel } =
    useInfinitePosts(
      query,
      revision,
      `${bootstrap.viewer.id}:${bootstrap.viewer.company?.id || "personal"}`,
    );
  return (
    <div className="nw-feed-stream">
      {mode !== "saved" &&
        (!companyId || bootstrap.viewer.company?.id === companyId) &&
        (!companyId || viewer.can_publish || !viewer.id) && (
          <div className="nw-composer-prompt nw-panel">
            {viewer.id && (
              personal ? <Avatar name={viewer.name} imageUrl={viewer.avatar_url} className="nw-person-avatar" /> :
                <CompanyLogo company={viewer.company} />
            )}
            <button onClick={() => onCompose(personal)} aria-label={personal ? "Share a personal post" : "Share an update, ask a question…"}>
              {personal ? "Share a personal post…" : <>Share an update<span className="nw-prompt-question">, ask a question</span>…</>}
            </button>
            <button
              className="nw-icon"
              aria-label="Create a photo post"
              onClick={() => onCompose(personal)}
            >
              <ImagePlus size={21} />
            </button>
          </div>
        )}
      {mode === "all" && !companyId && (
        <div className="nw-feed-tabs">
          <nav className="nw-tabs" aria-label="Feed">
            <button aria-current={!professionals ? "page" : undefined} onClick={() => selectFeed("")}>Business</button>
            <button aria-current={professionals ? "page" : undefined} onClick={() => selectFeed("#professionals")}>Professionals</button>
          </nav>
          {viewer.id && !professionals && (
            <button className="nw-following-filter" aria-label="Following" aria-pressed={following}
              title={following ? "Show all companies" : "Only companies you follow"}
              onClick={() => selectFeed(following ? "" : "#following")}>
              {following && <Check size={14} />}Following
            </button>
          )}
        </div>
      )}
      {mode === "saved" && (
        <div className="nw-section-heading">
          <h1>Saved posts</h1>
          <p>Useful ideas and conversations, kept together.</p>
        </div>
      )}
      {loading ? (
        <NetworkState loading />
      ) : error && !posts.length ? (
        <NetworkState error={error} retry={() => load()} />
      ) : !posts.length ? (
        <NetworkState
          title={
            companyId
              ? "No company posts yet"
              : mode === "saved"
                ? "Keep something worth coming back to"
                : professionals ? "Share the first field note" : following
                  ? "See the companies you follow here"
                  : "Your network starts here"
          }
        >
          <p>
            {companyId
              ? bootstrap.viewer.company?.id === companyId
                ? "Share your work, news or a useful idea. Your first post will appear here and in Network."
                : "This company has not shared a post yet. Follow it to see future work, news and ideas."
              : mode === "saved"
                ? "Save a post using its bookmark. It’ll be here when you need it."
                : professionals ? "Ask a question or share something you learned on a project."
                : "Follow companies to see their news, work and ideas. Join a community to start a conversation."}
          </p>
          {mode !== "saved" && !companyId && (
            <button
              className="nw-button"
              onClick={() =>
                professionals ? onCompose(true) : following
                  ? selectFeed("")
                  : actions.onNavigate("/communities")
              }
            >
              {professionals ? "Write a post" : following
                ? "See all companies"
                : "Explore communities"}
              <ArrowUpRight size={16} />
            </button>
          )}
        </NetworkState>
      ) : (
        posts.map((post, index) => (
          <Fragment key={post.id}>
            {post.project ? (
              <WorkCarousel
                key={post.id}
                post={post}
                actions={actions}
                viewer={bootstrap.viewer}
              />
            ) : (
              <NetworkPostCard
                post={post}
                actions={actions}
                viewer={bootstrap.viewer}
              />
            )}
            {feed && !professionals &&
              index === Math.min(1, posts.length - 1) &&
              !(suggestedAfter && posts.length < 4) && (
                <NetworkOpportunities
                  bootstrap={bootstrap}
                  followingOnly={following}
                />
              )}
            {feed && !professionals &&
              suggestedAfter &&
              index === Math.min(suggestedAfter, posts.length) - 1 && (
                <FeedCompanyRecommendations />
              )}
          </Fragment>
        ))
      )}
      {!loading &&
        !error &&
        !posts.length &&
        feed && !professionals &&
        suggestedAfter && <FeedCompanyRecommendations />}
      {error && posts.length > 0 && (
        <p className="nw-error" role="alert">
          {error}
          <button className="nw-text" onClick={() => load(true)}>
            Try again
          </button>
        </p>
      )}
      <div ref={sentinel} className="nw-feed-sentinel" aria-hidden="true" />
      {more && (
        <div className="nw-feed-loading" role="status">
          <LoaderCircle size={16} />
          Loading more posts…
        </div>
      )}
      {!loading && !error && !nextCursor && posts.length > 0 && (
        <p className="nw-feed-end">You’re all caught up.</p>
      )}
    </div>
  );
}
export { CompanySuggestions } from "./recommendations";

type FeedJob = {
  id: string;
  title: string;
  description: string;
  status: string;
  location: string;
  start_window?: string;
  budget_cents: number | null;
  company: NetworkBootstrap["suggested_companies"][number];
  created_at: string;
  quote_deadline?: string;
};
function NetworkOpportunities({
  bootstrap,
  followingOnly,
}: {
  bootstrap: NetworkBootstrap;
  followingOnly: boolean;
}) {
  const [job, setJob] = useState<FeedJob | null>(null),
    [rfp, setRfp] = useState<RfpRecord | null>(null);
  const companyId = bootstrap.viewer.company?.id;
  const followed = bootstrap.following_company_ids.join(",");
  useEffect(() => {
    const controller = new AbortController();
    setJob(null);
    setRfp(null);
    const allowed = new Set([companyId, ...bootstrap.following_company_ids]);
    const visible = (id: string) => !followingOnly || allowed.has(id);
    api<{ jobs: FeedJob[] }>(
      `/jobs?sample=${!!bootstrap.viewer.company?.is_demo}`,
      { signal: controller.signal },
    )
      .then((result) => {
        if (!controller.signal.aborted)
          setJob(
            result.jobs.find(
              (item) =>
                item.status === "open" &&
                visible(item.company.id) &&
                (!item.quote_deadline ||
                  new Date(item.quote_deadline).getTime() > Date.now()),
            ) || null,
          );
      })
      .catch(() => {});
    api<{ rfps: RfpRecord[] }>("/rfps?view=browse&page=1", {
      signal: controller.signal,
    })
      .then((result) => {
        if (!controller.signal.aborted)
          setRfp(
            result.rfps.find(
              (item) =>
                item.status === "open" &&
                visible(item.companyDetails.id) &&
                item.deadline >= new Date().toISOString().slice(0, 10),
            ) || null,
          );
      })
      .catch(() => {});
    return () => controller.abort();
  }, [companyId, followed, followingOnly]);
  function identity(company: FeedJob["company"], label: string) {
    return (
      <div className="nw-opportunity-identity">
        <CompanyLogo company={company} size={42} />
        <div>
          <Link to={companyPath(company)}>{company.name}</Link>
          <p>{label}</p>
        </div>
      </div>
    );
  }
  return (
    <>
      {job && (
        <article className="nw-panel nw-work-feed">
          <header>
            {identity(
              job.company,
              `New opportunity · ${networkTime(job.created_at)}`,
            )}
            <span className="nw-badge nw-opportunity-badge">
              Job · Open for quotes
            </span>
          </header>
          <Link to={`/jobs/${job.id}`}>
            <h2>{job.title}</h2>
          </Link>
          <p className="nw-opportunity-description">{job.description}</p>
          <div className="nw-opportunity-meta">
            <span>
              <MapPin size={14} />
              {job.location}
            </span>
            {job.start_window && (
              <span>
                <CalendarDays size={14} />
                {job.start_window}
              </span>
            )}
          </div>
          <footer>
            <div>
              <small>
                {job.budget_cents === null ? "Budget" : "Estimated budget"}
              </small>
              <strong>
                {job.budget_cents === null
                  ? "Open to proposals"
                  : new Intl.NumberFormat(undefined, {
                      style: "currency",
                      currency: "USD",
                      maximumFractionDigits: 0,
                    }).format(job.budget_cents / 100)}
              </strong>
            </div>
            <Link className="nw-button" to={`/jobs/${job.id}`}>
              View job
              <ArrowRight size={16} />
            </Link>
          </footer>
        </article>
      )}
      {rfp && (
        <article className="nw-panel nw-work-feed">
          <header>
            {identity(rfp.companyDetails, "Request for proposals")}
            <span className="nw-badge">RFP</span>
          </header>
          <Link to={`/network/rfps/${rfp.id}`}>
            <h2>{rfp.title}</h2>
          </Link>
          <p className="nw-opportunity-description">{rfp.description}</p>
          <footer>
            <small>
              Proposals due{" "}
              {new Date(`${rfp.deadline}T12:00:00`).toLocaleDateString(
                undefined,
                { month: "long", day: "numeric" },
              )}
            </small>
            <Link className="nw-button" to={`/network/rfps/${rfp.id}`}>
              Read RFP
              <ArrowRight size={16} />
            </Link>
          </footer>
        </article>
      )}
    </>
  );
}
