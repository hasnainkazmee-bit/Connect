import { postPath } from "./common";
import { Avatar, MemberName } from "../identity";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowRight,
  CornerDownRight,
  Send,
  LoaderCircle,
  X,
  LockKeyhole,
} from "lucide-react";
import { CompanyLogo, useNetworkResource } from "./common";
import {
  networkApi,
  networkDelete,
  networkError,
  networkPatch,
  networkPost,
  networkTime,
} from "./client";
import { MentionInput, MentionText } from "./mentions";
import { revealInNetwork } from "./scroll";
import type {
  NetworkBootstrap,
  NetworkComment,
  NetworkList,
  NetworkPost,
} from "./types";

export function PostComments({
  post,
  viewer,
  inline = false,
  focusRequest = 0,
  emptyMessage,
  onClose,
  onCountChange,
  onNavigate,
  onRequireAccount,
}: {
  post: Pick<
    NetworkPost,
    | "id"
    | "company"
    | "comment_count"
    | "community_id"
    | "comments_open"
    | "can_comment"
  >;
  viewer: NetworkBootstrap["viewer"];
  inline?: boolean;
  focusRequest?: number;
  emptyMessage?: string;
  onClose?: () => void;
  onCountChange: (delta: number) => void;
  onNavigate: (path: string) => void;
  onRequireAccount?: (returnTo?: string) => void;
}) {
  const id = post.id;
  const comments = useNetworkResource<NetworkList<NetworkComment>>(
    `/posts/${id}/comments?limit=50`,
    viewer.company?.id || "",
  );
  const [visibleThreads, setVisibleThreads] = useState(
    inline ? 3 : Number.MAX_SAFE_INTEGER,
  );
  // An initial fetch must never overwrite a comment sent while it was in flight.
  const [localComments, setLocalComments] = useState<
    Record<string, NetworkComment>
  >({});
  const commentItems = [
    ...new Map([
      ...(comments.data?.items || []).map(
        (comment) => [comment.id, comment] as const,
      ),
      ...Object.entries(localComments),
    ]).values(),
  ];
  const counted = useRef(new Set<string>());
  const draftKey = `colabb-network-comment:${viewer.id}:${viewer.company?.id || "none"}:${id}`;
  const [draft] = useState(() => {
    let saved = "";
    try {
      saved = sessionStorage.getItem(draftKey) || "";
      const parsed = JSON.parse(saved);
      if (typeof parsed.body === "string")
        return {
          body: parsed.body,
          users: Array.isArray(parsed.users)
            ? (parsed.users.filter(
                (id: unknown) => typeof id === "string",
              ) as string[])
            : [],
          companies: Array.isArray(parsed.companies)
            ? (parsed.companies.filter(
                (id: unknown) => typeof id === "string",
              ) as string[])
            : [],
        };
    } catch {}
    return { body: saved, users: [] as string[], companies: [] as string[] };
  });
  const [body, setBody] = useState(draft.body),
    [reply, setReply] = useState<NetworkComment | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [mentions, setMentions] = useState<string[]>(draft.users),
    [companyMentions, setCompanyMentions] = useState<string[]>(draft.companies),
    [loadMore, setLoadMore] = useState(false),
    [expandedReplies, setExpandedReplies] = useState<Record<string, boolean>>(
      {},
    ),
    [newCommentId, setNewCommentId] = useState("");
  const commentsPane = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLElement>(null);
  const inputId = inline ? `network-comment-${id}-input` : "network-comment";
  const headingId = `${inputId}-heading`;
  function focusComment() {
    const target =
      root.current?.querySelector<HTMLTextAreaElement>(`#${inputId}`) ||
      root.current?.querySelector<HTMLElement>(".nw-comment-gate");
    target?.focus({ preventScroll: true });
    revealInNetwork(target || null, true);
  }
  useEffect(() => {
    if (focusRequest) focusComment();
  }, [focusRequest, comments.loading]);
  function startReply(comment: NetworkComment) {
    if (onRequireAccount) {
      onRequireAccount(`${postPath(id, post.company)}?comments=1`);
      return;
    }
    setReply(comment);
    focusComment();
  }
  useEffect(() => {
    if (!newCommentId) return;
    const element = document.getElementById(`network-comment-${newCommentId}`);
    const pane = commentsPane.current;
    if (element && pane) revealInNetwork(element);
  }, [newCommentId]);
  useEffect(() => {
    const input = document.getElementById(
      inputId,
    ) as HTMLTextAreaElement | null;
    if (!input) return;
    input.style.height = "auto";
    const style = getComputedStyle(input);
    input.style.height = `${Math.min(parseFloat(style.maxHeight) || 116, Math.max(parseFloat(style.minHeight) || 44, input.scrollHeight))}px`;
  }, [body, inputId]);
  useEffect(() => {
    try {
      sessionStorage.setItem(
        draftKey,
        JSON.stringify({ body, users: mentions, companies: companyMentions }),
      );
    } catch {}
  }, [body, mentions, companyMentions, draftKey]);
  const attempt = useRef<{ body: string; id: string } | null>(null);
  function updateComment(updated: NetworkComment) {
    const previous = commentItems.find((c) => c.id === updated.id);
    setLocalComments((current) => ({ ...current, [updated.id]: updated }));
    comments.setData((data) =>
      data
        ? {
            ...data,
            items: data.items.map((c) => (c.id === updated.id ? updated : c)),
          }
        : data,
    );
    if (previous && !previous.deleted_at && updated.deleted_at) {
      onCountChange(-1);
    }
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || !body.trim()) return;
    setBusy(true);
    setError("");
    try {
      const payload = {
        body: body.trim(),
        parent_id: reply?.parent_id || reply?.id,
        mention_user_ids: mentions,
        mention_company_ids: companyMentions,
      };
      const encoded = JSON.stringify(payload);
      if (attempt.current?.body !== encoded)
        attempt.current = { body: encoded, id: crypto.randomUUID() };
      const result = await networkPost<{ comment: NetworkComment }>(
        `/posts/${id}/comments`,
        { client_id: attempt.current.id, ...payload },
      );
      attempt.current = null;
      setLocalComments((current) => ({
        ...current,
        [result.comment.id]: result.comment,
      }));
      comments.setData((d) => ({
        items: [
          ...(d?.items || []).filter((c) => c.id !== result.comment.id),
          result.comment,
        ],
        next_cursor: d?.next_cursor || null,
      }));
      if (result.comment.parent_id)
        setExpandedReplies((current) => ({
          ...current,
          [result.comment.parent_id!]: true,
        }));
      setNewCommentId(result.comment.id);
      setBody("");
      setReply(null);
      setMentions([]);
      setCompanyMentions([]);
      if (!counted.current.has(result.comment.id)) {
        counted.current.add(result.comment.id);
        onCountChange(1);
      }
      setVisibleThreads((count) => Math.max(count, commentItems.length + 1));
    } catch (e) {
      setError(networkError(e));
    } finally {
      setBusy(false);
    }
  }
  async function more() {
    if (!comments.data?.next_cursor) return;
    setLoadMore(true);
    try {
      const page = await networkApi<NetworkList<NetworkComment>>(
        `/posts/${id}/comments?limit=50&cursor=${encodeURIComponent(comments.data.next_cursor)}`,
      );
      comments.setData((d) => ({
        items: [
          ...(d?.items || []),
          ...page.items.filter(
            (c) => !d?.items.some((existing) => existing.id === c.id),
          ),
        ],
        next_cursor: page.next_cursor,
      }));
      setVisibleThreads((n) => n + 5);
    } catch (e) {
      setError(networkError(e));
    } finally {
      setLoadMore(false);
    }
  }
  const canWrite = post.can_comment;
  const hasHiddenThreads =
    commentItems.filter((comment) => !comment.parent_id).length >
    visibleThreads;
  return (
    <section
      className={`nw-comments${inline ? " nw-comments-inline" : ""}`}
      ref={root}
      id={`comments-${id}`}
      aria-labelledby={headingId}
    >
      <header
        className={`nw-comments-heading${post.comment_count || inline ? "" : " nw-sr"}`}
      >
        <h2 id={headingId}>
          Comments <span>{post.comment_count}</span>
        </h2>
        {inline ? (
          <button
            type="button"
            className="nw-text nw-comments-close"
            onClick={onClose}
            disabled={busy}
            aria-label="Close comments"
          >
            <X size={16} />
          </button>
        ) : (
          <span className="nw-comment-order">Oldest first</span>
        )}
      </header>
      <div
        className="nw-comments-scroll"
        ref={commentsPane}
        tabIndex={0}
        role="region"
        aria-label="Comments"
      >
        {comments.loading && !commentItems.length ? (
          <div
            className="nw-comments-status"
            role="status"
            aria-label="Loading comments"
          >
            <LoaderCircle size={16} className="nw-spin" />
            <span>Loading comments…</span>
          </div>
        ) : comments.error && !commentItems.length ? (
          <div className="nw-comments-status" role="alert">
            <span>Comments couldn’t load.</span>
            <button type="button" className="nw-text" onClick={comments.retry}>
              Try again
            </button>
          </div>
        ) : (
          <>
            {!commentItems.length && emptyMessage && (
              <p className="nw-comments-empty-prompt">{emptyMessage}</p>
            )}
            {commentItems
              .filter((comment) => !comment.parent_id)
              .slice(0, visibleThreads)
              .map((comment) => {
                const children = commentItems.filter(
                  (child) => child.parent_id === comment.id,
                );
                const expanded = expandedReplies[comment.id] !== false;
                return (
                  <div className="nw-comment-thread" key={comment.id}>
                    <CommentRow
                      comment={comment}
                      canReply={canWrite || (!viewer.id && post.comments_open)}
                      onReply={startReply}
                      onUpdated={updateComment}
                    />
                    {children.length > 0 && (
                      <>
                        <button
                          className="nw-replies-toggle"
                          aria-expanded={expanded}
                          aria-controls={`network-replies-${comment.id}`}
                          onClick={() =>
                            setExpandedReplies((current) => ({
                              ...current,
                              [comment.id]: !expanded,
                            }))
                          }
                        >
                          {expanded ? "Hide" : `View ${children.length}`}{" "}
                          {children.length === 1 ? "reply" : "replies"}
                        </button>
                        <div
                          className="nw-comment-child"
                          id={`network-replies-${comment.id}`}
                          hidden={!expanded}
                        >
                          {expanded &&
                            children.map((child) => (
                              <CommentRow
                                key={child.id}
                                comment={child}
                                canReply={
                                  canWrite || (!viewer.id && post.comments_open)
                                }
                                onReply={startReply}
                                onUpdated={updateComment}
                              />
                            ))}
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            {(hasHiddenThreads || comments.data?.next_cursor) && (
              <button
                className="nw-button nw-more-comments"
                disabled={loadMore}
                onClick={() =>
                  hasHiddenThreads ? setVisibleThreads((n) => n + 5) : more()
                }
              >
                {loadMore ? "Loading…" : "View more comments"}
              </button>
            )}
          </>
        )}
      </div>
      {canWrite ? (
        <form className="nw-comment-form" onSubmit={submit}>
          <span
            title={`Commenting as ${viewer.name}${post.company && viewer.company ? ` · ${viewer.company.name}` : ""}`}
          >
            {post.company && viewer.company ? <CompanyLogo company={viewer.company} size={32} /> :
              <Avatar name={viewer.name} imageUrl={viewer.avatar_url} className="nw-comment-avatar" />}
          </span>
          <div className="nw-comment-compose-main">
            {reply && (
              <div className="nw-replying">
                <CornerDownRight size={15} />
                <span>
                  Replying to <strong>{reply.author.name}</strong>
                </span>
                <button
                  type="button"
                  aria-label="Cancel reply"
                  onClick={() => {
                    setReply(null);
                    focusComment();
                  }}
                >
                  <X size={16} />
                </button>
              </div>
            )}
            <label className="nw-sr" htmlFor={inputId}>
              {reply ? "Write a reply" : "Write a comment"}
            </label>
            <div className="nw-comment-entry">
              <MentionInput
                id={inputId}
                value={body}
                onChange={setBody}
                onMention={(id, kind) =>
                  kind === "user"
                    ? setMentions((current) => [...new Set([...current, id])])
                    : setCompanyMentions((current) => [
                        ...new Set([...current, id]),
                      ])
                }
                communityId={post.community_id}
                placeholder={
                  reply
                    ? `Reply to ${reply.author.name.split(" ")[0]}…`
                    : "Add a comment…"
                }
                rows={1}
                maxLength={5000}
                submitOnEnter
                describedBy={`${inputId}-help`}
              />
              <button
                className="nw-comment-send"
                title={reply ? "Post reply" : "Post comment"}
                aria-label={
                  busy
                    ? "Sending comment"
                    : reply
                      ? "Post reply"
                      : "Post comment"
                }
                disabled={busy || !body.trim()}
              >
                {busy ? (
                  <LoaderCircle size={18} className="nw-spin" />
                ) : (
                  <Send size={18} />
                )}
              </button>
            </div>
            <span id={`${inputId}-help`} className="nw-sr">
              Commenting as {viewer.name}. Enter to send, Shift + Enter for a
              new line. Use @ to mention someone.
            </span>
            {error && (
              <p className="nw-error" role="alert">
                {error}
              </p>
            )}
          </div>
        </form>
      ) : (
        <div className="nw-comment-gate" tabIndex={-1}>
          <LockKeyhole size={17} />
          <p>
            {!post.comments_open
              ? "Comments are turned off for this post. You can still read the discussion."
              : !viewer.id
                ? "Sign in to join the conversation."
                : !viewer.email_verified
                  ? "Verify your email to join the conversation."
                  : post.community_id
                    ? "Join this community to take part in the discussion."
                    : "Join or create your company to take part."}
          </p>
          {!viewer.id && post.comments_open && (
            <button
              className="nw-text"
              onClick={() =>
                onRequireAccount?.(`${postPath(id, post.company)}?comments=1`)
              }
            >
              Sign in <ArrowRight size={15} />
            </button>
          )}
          {post.community_id && post.comments_open && viewer.email_verified && (
            <button
              className="nw-text"
              onClick={() => onNavigate(`/communities/${post.community_id}`)}
            >
              Open community <ArrowRight size={15} />
            </button>
          )}
          {error && (
            <p className="nw-error" role="alert">
              {error}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
function CommentRow({
  comment,
  onReply,
  onUpdated,
  canReply,
}: {
  comment: NetworkComment;
  onReply: (c: NetworkComment) => void;
  onUpdated: (c: NetworkComment) => void;
  canReply: boolean;
}) {
  const [editing, setEditing] = useState(false),
    [deleting, setDeleting] = useState(false),
    [body, setBody] = useState(comment.body),
    [mentions, setMentions] = useState({
      users:
        comment.mentions?.filter((m) => m.kind === "user").map((m) => m.id) ||
        [],
      companies:
        comment.mentions
          ?.filter((m) => m.kind === "company")
          .map((m) => m.id) || [],
    }),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const r = await networkPatch<{ comment: NetworkComment }>(
        `/comments/${comment.id}`,
        {
          version: comment.version,
          body: body.trim(),
          mention_user_ids: mentions.users,
          mention_company_ids: mentions.companies,
        },
      );
      onUpdated(r.comment);
      setEditing(false);
    } catch (e) {
      setError(networkError(e));
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    setBusy(true);
    setError("");
    try {
      await networkDelete(`/comments/${comment.id}`, {
        version: comment.version,
      });
      onUpdated({
        ...comment,
        body: "",
        deleted_at: new Date().toISOString(),
        can_edit: false,
      });
      setDeleting(false);
    } catch (e) {
      setError(networkError(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <article className="nw-comment" id={`network-comment-${comment.id}`}>
      <Avatar
        name={comment.author.name}
        imageUrl={comment.author.avatar_url}
        className="nw-comment-avatar"
      />
      <div className="nw-comment-main">
        <div className="nw-comment-by">
          <strong>
            <MemberName person={comment.author} />
          </strong>
          <span>
            {comment.company?.name}
            {comment.company ? " · " : ""}
            <time dateTime={comment.created_at}>
              {networkTime(comment.created_at)}
              {comment.updated_at && comment.updated_at !== comment.created_at
                ? " · Edited"
                : ""}
            </time>
          </span>
        </div>
        {editing ? (
          <form onSubmit={save}>
            <label className="nw-sr" htmlFor={`edit-${comment.id}`}>
              Edit comment
            </label>
            <MentionInput
              id={`edit-${comment.id}`}
              value={body}
              onChange={setBody}
              rows={3}
              maxLength={5000}
              onMention={(id, kind) =>
                setMentions((v) => ({
                  ...v,
                  [kind === "user" ? "users" : "companies"]: [
                    ...new Set([
                      ...(kind === "user" ? v.users : v.companies),
                      id,
                    ]),
                  ],
                }))
              }
            />
            <div className="nw-actions">
              <button
                className="nw-button nw-primary"
                disabled={busy || !body.trim()}
              >
                Save changes
              </button>
              <button
                type="button"
                className="nw-button"
                onClick={() => {
                  setEditing(false);
                  setBody(comment.body);
                }}
              >
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <p className={comment.deleted_at ? "nw-muted" : ""}>
            {comment.deleted_at ? (
              "This comment was deleted."
            ) : (
              <MentionText text={comment.body} mentions={comment.mentions} />
            )}
          </p>
        )}
        {!comment.deleted_at && !editing && (
          <div className="nw-comment-actions">
            {canReply && (
              <button onClick={() => onReply(comment)}>Reply</button>
            )}
            {comment.can_edit && (
              <>
                <button onClick={() => setEditing(true)}>Edit</button>
                <button onClick={() => setDeleting(true)}>Delete</button>
              </>
            )}
          </div>
        )}
        {deleting && (
          <div className="nw-inline-confirm">
            <p>Delete your comment? Replies will remain.</p>
            <div className="nw-actions">
              <button className="nw-button" disabled={busy} onClick={remove}>
                Delete comment
              </button>
              <button
                className="nw-button nw-quiet"
                onClick={() => setDeleting(false)}
              >
                Keep comment
              </button>
            </div>
          </div>
        )}
        {error && (
          <p className="nw-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </article>
  );
}
