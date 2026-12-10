import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  BriefcaseBusiness,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Copy,
  Grid3X3,
  ImagePlus,
  LoaderCircle,
  Play,
  Plus,
  X,
} from "lucide-react";
import { companyContentPath } from "../../api/src/shared/content-paths";
import { useApp } from "./context";
import { useCompanyFollowing } from "./company-follow";
import { ShareButton } from "./share-link";
import { NetworkPostCard, type PostActions } from "./network/feed";
import { PostComments } from "./network/comments";
import { NetworkState, companyPath } from "./network/common";
import { networkApi, networkError } from "./network/client";
import { useInfinitePosts } from "./network/infinite-posts";
import type {
  NetworkBootstrap,
  NetworkList,
  NetworkPost,
  NetworkCompany,
  ProjectBrief,
} from "./network/types";
import type { Company, Project } from "./types";
import "./brand/company-work.css";

export function projectComposerPath(id = "new") {
  return `/network/compose/${crypto.randomUUID()}?project=${id}`;
}

export function ProjectGrid({
  projects,
  company,
}: {
  projects: Project[];
  company: Company;
}) {
  return (
    <div className="company-media-grid work-grid">
      {projects.map((project) => (
        <Link
          key={project.id}
          className="company-grid-tile work-grid-tile"
          style={
            {
              "--work-ratio": (project.media_format || "4:5").replace(":", "/"),
            } as CSSProperties
          }
          to={companyContentPath(company, "projects", project.id)}
          aria-label={`View project: ${project.name}`}
        >
          {project.image_url &&
            !["/assets/solar.jpg", "/assets/office.jpg"].includes(
              project.image_url,
            ) && (
              <img
                src={project.image_url}
                alt=""
                loading="lazy"
                decoding="async"
              />
            )}
          <span className="company-tile-kind">
            <BriefcaseBusiness size={18} />
          </span>
          <span className="work-grid-caption">
            <strong>{project.name}</strong>
            {!project.image_url && <span>{project.description}</span>}
          </span>
        </Link>
      ))}
    </div>
  );
}

export function CompanyPostGrid({
  company,
  projects,
  bootstrap,
  revision,
  actions,
  owner,
}: {
  company: Company;
  projects: Project[];
  bootstrap: NetworkBootstrap;
  revision: number;
  actions: PostActions;
  owner: boolean;
}) {
  const [mode, setMode] = useState<"grid" | "videos" | "work">("grid");
  const [selected, setSelected] = useState<NetworkPost | null>(null);
  const [focus, setFocus] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const navigate = useNavigate();
  const feed = useInfinitePosts(
    new URLSearchParams({
      company_id: company.id,
      limit: "24",
      ...(mode === "videos" ? { media: "videos" } : {}),
    }).toString(),
    revision,
    `${bootstrap.viewer.id}:${bootstrap.viewer.company?.id}`,
  );
  useEffect(() => {
    if (selected && !dialog.current?.open) dialog.current?.showModal();
    if (!selected && dialog.current?.open) dialog.current.close();
  }, [selected]);
  const close = () => {
    setSelected(null);
    opener.current?.focus({ preventScroll: true });
  };
  const openPost = (post: NetworkPost, target: HTMLElement) => {
    opener.current = target;
    setSelected(post);
    setFocus(0);
  };
  return (
    <>
      <div className="company-grid-toolbar">
        <div
          className="company-grid-toggles"
          role="group"
          aria-label="Post view"
        >
          {(
            [
              ["grid", "All posts", Grid3X3],
              ["videos", "Videos", Play],
              ["work", "Work", BriefcaseBusiness],
            ] as const
          ).map(([key, label, Icon]) => (
            <button
              key={key}
              aria-label={label}
              title={label}
              aria-pressed={mode === key}
              onClick={() => setMode(key)}
            >
              <Icon size={21} strokeWidth={1.7} />
            </button>
          ))}
        </div>
        {owner && (
          <button
            className="company-add-content"
            onClick={() =>
              navigate(
                mode === "work"
                  ? projectComposerPath()
                  : `/network/compose/${crypto.randomUUID()}`,
              )
            }
          >
            <Plus size={17} />
            {mode === "work" ? "Add project" : "Create post"}
          </button>
        )}
      </div>
      {mode === "work" ? (
        projects.length ? (
          <ProjectGrid projects={projects} company={company} />
        ) : (
          <div className="company-grid-empty">
            <BriefcaseBusiness size={28} />
            <h3>No projects yet</h3>
            <p>
              {owner
                ? "A title, a few words, and your work. Start here."
                : "Project work will appear here."}
            </p>
          </div>
        )
      ) : (
        <>
          {feed.loading ? (
            <NetworkState loading />
          ) : feed.error && !feed.posts.length ? (
            <NetworkState error={feed.error} retry={() => feed.load()} />
          ) : !feed.posts.length ? (
            <div className="company-grid-empty">
              <ImagePlus size={28} />
              <h3>{mode === "videos" ? "No videos yet" : "No posts yet"}</h3>
              <p>
                {owner
                  ? "Share something you’re working on."
                  : "Follow this company to see what they share next."}
              </p>
            </div>
          ) : (
            <div className="company-media-grid">
              {feed.posts.map((post) => {
                const media = post.files.find((f) =>
                  /^(image|video)\//.test(f.mime_type),
                );
                const video = media?.mime_type.startsWith("video/");
                return (
                  <button
                    key={post.id}
                    className={`company-grid-tile ${!media ? "company-text-tile" : ""}`}
                    onClick={(e) => openPost(post, e.currentTarget)}
                    aria-label={`Open ${post.project?.name || post.title || post.body.slice(0, 80) || "post"}`}
                  >
                    {media ? (
                      video ? (
                        <img
                          src={media.url + "?poster=1&width=640"}
                          alt=""
                          loading="lazy"
                          decoding="async"
                        />
                      ) : (
                        <img
                          src={media.url + "?width=640"}
                          alt=""
                          loading="lazy"
                          decoding="async"
                        />
                      )
                    ) : (
                      <span>
                        {post.title && <strong>{post.title}</strong>}
                        <span>{post.body}</span>
                      </span>
                    )}
                    {(post.project || video || post.files.length > 1) && (
                      <span className="company-tile-kind">
                        {post.project ? (
                          <BriefcaseBusiness size={18} />
                        ) : video ? (
                          <Play size={18} fill="currentColor" />
                        ) : (
                          <Copy size={18} />
                        )}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
          {feed.nextCursor && (
            <div ref={feed.sentinel} className="company-grid-more">
              <button onClick={() => feed.load(true)} disabled={feed.more}>
                {feed.more ? "Loading…" : "More posts"}
              </button>
            </div>
          )}
          {feed.error && feed.posts.length > 0 && (
            <p role="alert">
              {feed.error}
              <button onClick={() => feed.load(true)}>Retry</button>
            </p>
          )}
        </>
      )}
      <dialog
        ref={dialog}
        className="company-post-dialog nw-root"
        aria-label="Company post"
        onCancel={close}
        onClose={close}
        onClick={(e) => {
          if (e.target === e.currentTarget) close();
        }}
      >
        <div className="company-post-dialog-inner">
          <button
            className="company-dialog-close"
            aria-label="Close post"
            onClick={close}
          >
            <X size={19} />
          </button>
          {selected && (
            <NetworkPostCard
              key={selected.id}
              post={selected}
              detail
              viewer={bootstrap.viewer}
              actions={{
                ...actions,
                onComments: () => setFocus((n) => n + 1),
                onPost: () => setFocus((n) => n + 1),
              }}
            >
              {selected.project && (
                <Link
                  className="work-dialog-link"
                  to={companyContentPath(
                    company,
                    "projects",
                    selected.project.id,
                  )}
                >
                  <BriefcaseBusiness size={16} />
                  {selected.project.name}
                  <ChevronRight size={16} />
                </Link>
              )}
              <PostComments
                key={selected.id}
                post={selected}
                viewer={bootstrap.viewer}
                focusRequest={focus}
                onNavigate={actions.onNavigate}
                onRequireAccount={actions.onRequireAccount}
                onCountChange={(delta) =>
                  setSelected((p) =>
                    p
                      ? {
                          ...p,
                          comment_count: Math.max(0, p.comment_count + delta),
                        }
                      : p,
                  )
                }
              />
            </NetworkPostCard>
          )}
        </div>
      </dialog>
    </>
  );
}

export function WorkCarousel({
  post,
  actions,
  viewer,
}: {
  post: NetworkPost;
  actions: PostActions;
  viewer: NetworkBootstrap["viewer"];
}) {
  const [entries, setEntries] = useState([post]);
  const [index, setIndex] = useState(0);
  const [cursor, setCursor] = useState<string | null>(
    post.project_origin ? null : String(post.sequence),
  );
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const touch = useRef<[number, number] | null>(null);
  const lock = useRef(false);
  const project = post.project!;
  const hasLegacyBrief =
    !cursor && !entries.some((entry) => entry.project_origin);
  const showingBrief = hasLegacyBrief && index === entries.length;
  async function older() {
    if (lock.current) return;
    if (index + 1 < entries.length) {
      setIndex(index + 1);
      return;
    }
    if (!cursor) {
      if (hasLegacyBrief) setIndex(entries.length);
      return;
    }
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const page = await networkApi<NetworkList<NetworkPost>>(
        `/posts?project_id=${project.id}&limit=20&cursor=${cursor}`,
      );
      setEntries((old) => [
        ...old,
        ...page.items.filter((p) => !old.some((o) => o.id === p.id)),
      ]);
      setCursor(page.next_cursor);
      if (page.items.length || !entries.some((entry) => entry.project_origin))
        setIndex(index + 1);
    } catch (e) {
      setError(networkError(e));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const current = entries[Math.min(index, entries.length - 1)];
  const textOnly = !current.files.some((f) =>
    /^(image|video)\//.test(f.mime_type),
  );
  return (
    <section
      className={`work-feed-card${textOnly ? " work-feed-text" : ""}`}
      style={
        {
          "--work-ratio": project.media_format.replace(":", "/"),
        } as CSSProperties
      }
      aria-label={`Project progress: ${project.name}`}
      onTouchStart={(e) => {
        touch.current = [e.touches[0].clientX, e.touches[0].clientY];
      }}
      onTouchEnd={(e) => {
        if (!touch.current) return;
        const [x, y] = touch.current;
        touch.current = null;
        const dx = e.changedTouches[0].clientX - x,
          dy = e.changedTouches[0].clientY - y;
        if (Math.abs(dx) < 65 || Math.abs(dy) > Math.abs(dx) / 2) return;
        const target = e.target as HTMLElement;
        if (target.closest("video,input,textarea")) return;
        const track = target.closest<HTMLElement>(".nw-gallery-track");
        if (track && track.scrollWidth > track.clientWidth + 4) return;
        if (dx < 0) void older();
        else setIndex((i) => Math.max(0, i - 1));
      }}
    >
      <div className="work-feed-heading">
        <Link to={companyContentPath(post.company, "projects", project.id)}>
          <BriefcaseBusiness size={18} />
          <span>
            <small>PROJECT</small>
            <strong>{project.name}</strong>
          </span>
        </Link>
        <div className="work-progress-nav" aria-label="Project progress">
          <button
            aria-label="Newer update"
            disabled={!index}
            onClick={() => setIndex((i) => i - 1)}
          >
            <ChevronLeft size={17} />
          </button>
          <span aria-live="polite">
            {showingBrief || current.project_origin
              ? "Original brief"
              : index === 0
                ? "Latest update"
                : "Earlier update"}
          </span>
          <button
            aria-label="Earlier update"
            disabled={
              busy ||
              (!cursor && index >= entries.length - (hasLegacyBrief ? 0 : 1))
            }
            onClick={() => void older()}
          >
            {busy ? <LoaderCircle size={17} /> : <ChevronRight size={17} />}
          </button>
        </div>
      </div>
      {showingBrief ? (
        <Link
          className="work-legacy-slide"
          to={companyContentPath(post.company, "projects", project.id)}
        >
          {project.image_url && (
            <img src={project.image_url} alt="" loading="lazy" />
          )}
          <div>
            <strong>{project.name}</strong>
            <p>{project.description}</p>
            <span>
              View project <ChevronRight size={15} />
            </span>
          </div>
        </Link>
      ) : (
        <NetworkPostCard
          key={current.id}
          post={current}
          actions={actions}
          viewer={viewer}
        />
      )}
      {!showingBrief && textOnly && current.body.length > 350 && (
        <button
          className="work-read-update"
          onClick={() => actions.onPost(current.id, current.company)}
        >
          Read full update
        </button>
      )}
      {error && (
        <p role="alert" className="nw-error">
          {error}
          <button onClick={() => void older()}>Retry</button>
        </p>
      )}
    </section>
  );
}

export function PublicWorkPage() {
  const { id, username } = useParams();
  const { session, signIn, revision } = useApp();
  const follows = useCompanyFollowing();
  const navigate = useNavigate();
  const [project, setProject] = useState<
    | (ProjectBrief & {
        company: NetworkCompany;
        can_update: boolean;
        location?: string;
        size?: string;
        completed_year?: number;
        url?: string;
      })
    | null
  >(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    setProject(null);
    setError("");
    networkApi<{ project: NonNullable<typeof project> }>(
      `/work/${id}?company=${encodeURIComponent(username || "")}`,
      { signal: controller.signal },
    )
      .then((r) => {
        if (!controller.signal.aborted) setProject(r.project);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(networkError(e));
      });
    return () => controller.abort();
  }, [id, username, revision, session.activeCompanyId]);
  const posts = useInfinitePosts(
    `project_id=${id}&limit=20`,
    revision,
    `${session.user?.id}:${session.activeCompanyId}`,
  );
  const actions: PostActions = {
    onPost: (postId, company) =>
      navigate(
        companyContentPath(company || project!.company, "posts", postId),
      ),
    onNavigate: (path) =>
      navigate(path.startsWith("/network") ? path : `/network${path}`),
    onFile: (file) =>
      navigate(
        `/network/files/${file.id}?${new URLSearchParams({ name: file.name, type: file.mime_type })}`,
      ),
    onRequireAccount: !session.user
      ? () => signIn(location.pathname, "register")
      : undefined,
  };
  if (error || !project)
    return (
      <div className="work-page nw-root">
        <NetworkState error={error} loading={!error} />
      </div>
    );
  return (
    <main className="work-page nw-root">
      <Link className="work-back" to={companyPath(project.company) + "#posts"}>
        <ArrowLeft size={16} />
        {project.company.name}
      </Link>
      <header className="work-page-heading">
        <div>
          <span className="work-eyebrow">PROJECT</span>
          <h1>{project.name}</h1>
          <p>{project.description}</p>
        </div>
        <div>
          <ShareButton
            path={companyContentPath(project.company, "projects", project.id)}
            title={project.name}
            label="Share project"
          />
          {project.can_update && (
            <button
              className="nw-button nw-primary"
              onClick={() => navigate(projectComposerPath(project.id))}
            >
              <Plus size={17} />
              Add update
            </button>
          )}
        </div>
      </header>
      <div className="work-detail-layout">
        <aside className="work-original">
          {project.image_url && (
            <img
              className="work-original-cover"
              style={{ aspectRatio: project.media_format.replace(":", "/") }}
              src={project.image_url}
              alt={project.name}
            />
          )}
          {(project.start_date || project.end_date) && (
            <div className="work-dates">
              <CalendarDays size={17} />
              <span>
                {project.start_date && (
                  <span>Started {project.start_date}</span>
                )}
                {project.end_date && <span>Ends {project.end_date}</span>}
              </span>
            </div>
          )}
          {(project.location || project.size || project.completed_year) && (
            <p className="work-legacy-facts">
              {[project.location, project.size, project.completed_year]
                .filter(Boolean)
                .join(" · ")}
            </p>
          )}
          {project.url && /^https?:\/\//.test(project.url) && (
            <a href={project.url} target="_blank" rel="noopener noreferrer">
              Project website ↗
            </a>
          )}
          {project.can_update && (
            <Link
              className="work-correct-details"
              to={`/settings/profile/portfolio/${project.id}`}
            >
              Manage project details
            </Link>
          )}
        </aside>
        <section className="work-updates" aria-label="Project updates">
          <h2>
            Project progress <span>Latest first</span>
          </h2>
          {posts.loading || posts.error ? (
            <NetworkState
              loading={posts.loading}
              error={posts.error}
              retry={() => posts.load()}
            />
          ) : posts.posts.length ? (
            posts.posts.map((post) => (
              <div key={post.id} className="work-timeline-entry">
                <span className="work-entry-label">
                  {post.project_origin ? "Original brief" : "Project update"}
                </span>
                <NetworkPostCard
                  post={post}
                  actions={actions}
                  viewer={follows.bootstrap.data?.viewer}
                />
              </div>
            ))
          ) : (
            <p>
              No updates yet.{" "}
              {project.can_update
                ? "Share the next step when you’re ready."
                : "Follow this company to see its progress."}
            </p>
          )}
          {posts.nextCursor && (
            <div ref={posts.sentinel}>
              <button
                className="nw-button"
                disabled={posts.more}
                onClick={() => posts.load(true)}
              >
                {posts.more ? "Loading…" : "Earlier updates"}
              </button>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
