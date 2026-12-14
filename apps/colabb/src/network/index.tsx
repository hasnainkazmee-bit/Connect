import { Avatar } from "../identity";
import { GetVerifiedLink } from "../get-verified-link";
import { SectionNav } from "../section-nav";
import { useSpaces } from "../spaces/context";
import { companyPostRoute } from "../../../api/src/shared/content-paths";
import { CompanyRecommendationsProvider } from "./recommendations";
import {
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Link,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useSearchParams,
} from "react-router-dom";
import {
  ArrowRight,
  AudioLines,
  Bell,
  Bookmark,
  Building2,
  Check,
  Compass,
  FilePenLine,
  FileText,
  Flag,
  MessageSquare,
  Plus,
  Settings2,
  Users,
} from "lucide-react";
import { useApp } from "../context";
import { CompanyMessageLink } from "../company-message-link";
import { api } from "../api";
import {
  CompanyLogo,
  NetworkState,
  companyPath,
  postPath,
  useNetworkResource,
} from "./common";
import { networkApi, networkPost, networkError } from "./client";
import { isPublicNetworkPath } from "./access";
import { NetworkFeed, CompanySuggestions, type PostActions } from "./feed";

import { PostDetail } from "./post-detail";
import { NetworkFileViewer } from "./media";
import type { CommunityProps } from "./communities";
import { communityRoute } from "./community-data";
import type {
  NetworkAttachment,
  NetworkBootstrap,
  NetworkCompany,
} from "./types";
import "./styles.css";
import "./social-first.css";

const NetworkDrafts = lazy(() => import("./drafts").then(m => ({ default: m.NetworkDrafts })));
const NetworkNotifications = lazy(() => import("./notifications").then(m => ({ default: m.NetworkNotifications })));
const PostLifecycle = lazy(() => import("./lifecycle").then(m => ({ default: m.PostLifecycle })));
const SourcingJobDraft = lazy(() => import("./lifecycle").then(m => ({ default: m.SourcingJobDraft })));
const PlatformReports = lazy(() => import("./lifecycle").then(m => ({ default: m.PlatformReports })));
const CommunityMain = lazy(() => import("./communities").then(m => ({ default: m.CommunityMain })));
const CommunityAside = lazy(() => import("./communities").then(m => ({ default: m.CommunityAside })));
const RfpDirectory = lazy(() =>
  import("../rfp").then((module) => ({ default: module.RfpDirectory })),
);
const SpacesPage = lazy(() =>
  import("../spaces/page").then((m) => ({ default: m.SpacesPage })),
);
const SpacesFeedStrip = lazy(() =>
  import("../spaces/page").then((m) => ({ default: m.SpacesFeedStrip })),
);
const SpacesCompanion = lazy(() =>
  import("../spaces/room").then((m) => ({ default: m.SpacesCompanion })),
);
const RfpBuilder = lazy(() =>
  import("../rfp").then((module) => ({ default: module.RfpBuilder })),
);
const RfpDetail = lazy(() =>
  import("../rfp").then((module) => ({ default: module.RfpDetail })),
);

const NetworkComposer = lazy(() => import("./composer").then(({ NetworkComposer }) => ({ default: NetworkComposer })));

export function NetworkPage() {
  const spaces = useSpaces();
  const { session, signIn } = useApp(),
    location = useLocation(),
    navigate = useNavigate(),
    [params] = useSearchParams(),
    [revision, setRevision] = useState(0);
  const bootstrap = useNetworkResource<NetworkBootstrap>(
      "/bootstrap",
      `${session.user?.id || "guest"}:${session.activeCompanyId || ""}`,
    ),
    scopedPost = companyPostRoute(location.pathname),
    path = scopedPost
      ? `/posts/${scopedPost.id}`
      : location.pathname.replace(/^\/network/, "") || "/";
  useEffect(() => {
    if (!session.user) return;
    const controller = new AbortController();
    let timer = 0;
    const update = () => {
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        void networkApi<{ unread_count: number }>("/notifications?limit=1", {
          signal: controller.signal,
        })
          .then(({ unread_count }) =>
            bootstrap.setData((data) =>
              data ? { ...data, unread_count } : data,
            ),
          )
          .catch(() => {});
      }, 200);
    };
    window.addEventListener("connect:network-activity", update);
    window.addEventListener("connect:notifications-read", update);
    return () => {
      clearTimeout(timer);
      controller.abort();
      window.removeEventListener("connect:network-activity", update);
      window.removeEventListener("connect:notifications-read", update);
    };
  }, [session.user?.id, session.activeCompanyId]);
  const content = useRef<HTMLDivElement>(null),
    scrolls = useRef(new Map<string, number>()),
    [companyContext, setCompanyContext] = useState<NetworkCompany | null>(null);
  useEffect(() => {
    document.body.classList.add("nw-enabled");
    const header = document.querySelector(".jobs-site-header");
    const measure = () =>
      document.documentElement.style.setProperty(
        "--nw-header-height",
        `${header?.getBoundingClientRect().height || 88}px`,
      );
    measure();
    const observer = new ResizeObserver(measure);
    if (header) observer.observe(header);
    return () => {
      document.body.classList.remove("nw-enabled");
      observer.disconnect();
    };
  }, []);
  function remember() {
    if (content.current) scrolls.current.set(path, content.current.scrollTop);
  }
  function go(suffix: string, replace = false) {
    const destination =
      suffix.startsWith("/network") || companyPostRoute(suffix)
        ? suffix
        : `/network${suffix === "/" ? "" : suffix}`;
    if (!session.user && !isPublicNetworkPath(destination)) {
      signIn(destination);
      return;
    }
    remember();
    navigate(destination, {
      replace,
      state: { networkOrigin: location.pathname + location.search },
    });
  }
  function back() {
    if (location.state?.networkOrigin) {
      remember();
      navigate(-1);
    } else go("/");
  }
  const refresh = () => {
      setRevision((n) => n + 1);
      bootstrap.retry();
    },
    sidebarRefresh = () => bootstrap.retry();
  const onCompose = ({
    communityId,
    topicId,
    personal,
  }: { communityId?: string; topicId?: string; personal?: boolean } = {}) => {
    const q = new URLSearchParams({
      ...(communityId ? { community_id: communityId } : {}),
      ...(topicId ? { topic_id: topicId } : {}),
      ...(personal ? { personal: "true" } : {}),
    });
    go(`/compose/${crypto.randomUUID()}${q.size ? `?${q}` : ""}`);
  };
  const onFile = (file: NetworkAttachment) => {
    remember();
    navigate(
      `/network/files/${file.id}?${new URLSearchParams({ name: file.name, type: file.mime_type })}`,
      { state: { networkFileOrigin: location.pathname + location.search } },
    );
  };
  const actions: PostActions = {
    onNavigate: go,
    onPost: (id, company) =>
      go(company ? postPath(id, company) : `/posts/${id}`),
    onComments: (id, company) =>
      go(`${company ? postPath(id, company) : `/posts/${id}`}?comments=1`),
    onFile,
    onChanged: refresh,
    onRequireAccount: !session.user
      ? (returnTo) => signIn(returnTo || location.pathname + location.search)
      : undefined,
  };
  useLayoutEffect(() => {
    const el = content.current;
    if (!el) return;
    const desired = scrolls.current.get(path) || 0;
    let restored = false;
    const restore = () => {
      if (!el || restored) return;
      if (desired === 0 || el.scrollHeight - el.clientHeight >= desired) {
        el.scrollTop = desired;
        restored = true;
      }
    };
    restore();
    const observer = new MutationObserver(restore);
    observer.observe(el, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [path, bootstrap.loading]);
  useEffect(() => {
    if (path === "/compose") onCompose();
  }, [path]);
  if (!session.user && !isPublicNetworkPath(path))
    return (
      <div className="nw-root">
        <div className="nw-task-page nw-small-task">
          <NetworkState title="Join the conversation">
            <p>
              Create an account to share updates, follow companies and take
              part.
            </p>
            <button
              className="nw-button nw-primary"
              onClick={() =>
                signIn(location.pathname + location.search, "register")
              }
            >
              Sign up
              <ArrowRight size={17} />
            </button>
            <Link className="nw-text" to="/network">
              Keep browsing
            </Link>
          </NetworkState>
        </div>
      </div>
    );
  if (
    (bootstrap.loading && !bootstrap.data) ||
    (bootstrap.error && !bootstrap.data)
  )
    return (
      <div className="nw-root">
        <div className="nw-task-page">
          <NetworkState
            loading={bootstrap.loading}
            error={bootstrap.error}
            retry={bootstrap.retry}
          />
        </div>
      </div>
    );
  if (!bootstrap.data) return null;
  const data = bootstrap.data,
    parts = path.split("/").filter(Boolean),
    communityArea = parts[0] === "communities" || parts[0] === "invitations",
    rfpArea = parts[0] === "rfps",
    rfpBuilder = rfpArea && (parts[1] === "new" || parts[2] === "edit"),
    task =
      !!communityRoute(path).task ||
      rfpBuilder ||
      ["compose", "files"].includes(parts[0]) ||
      (parts[0] === "posts" && !!parts[2]);
  const communityProps: CommunityProps = {
    viewer: data.viewer,
    path,
    onNavigate: go,
    onCompose,
    onPost: actions.onPost,
    onRefresh: refresh,
    revision,
  };
  let main: ReactNode;
  if (rfpArea)
    main = (
      <Suspense fallback={<NetworkState loading />}>
        <Routes>
          <Route path="rfps" element={<RfpDirectory />} />
          <Route
            path="rfps/new"
            element={<RfpBuilder key={`${path}:${session.activeCompanyId}`} />}
          />
          <Route
            path="rfps/:id/edit"
            element={<RfpBuilder key={`${path}:${session.activeCompanyId}`} />}
          />
          <Route
            path="rfps/:id"
            element={<RfpDetail key={`${path}:${session.activeCompanyId}`} />}
          />
        </Routes>
      </Suspense>
    );
  else if (parts[0] === "spaces")
    main = (
      <Suspense fallback={<NetworkState loading />}>
        <SpacesPage id={parts[1]} />
      </Suspense>
    );
  else if (parts[0] === "files") main = <NetworkFileViewer id={parts[1]} />;
  else if (parts[0] === "compose")
    main = (
      <NetworkComposer
        key={parts[1]}
        draftId={parts[1]}
        initialCommunityId={params.get("community_id") || undefined}
        initialTopicId={params.get("topic_id") || undefined}
        initialProject={params.get("project") || undefined}
        initialPersonal={params.get("personal") === "true"}
        bootstrap={data}
        onBack={back}
        onPublished={(post) => {
          refresh();
          go(
            post.project_id && post.company
              ? `/${post.company.username || post.company.slug}/projects/${post.project_id}`
              : postPath(post.id, post.company),
            true,
          );
        }}
        onDraftChanged={sidebarRefresh}
        onFile={onFile}
      />
    );
  else if (parts[0] === "posts" && parts[2] === "edit")
    main = (
      <NetworkComposer
        key={`edit-${parts[1]}`}
        editId={parts[1]}
        bootstrap={data}
        onBack={back}
        onPublished={(post) => {
          refresh();
          go(postPath(post.id, post.company), true);
        }}
        onDraftChanged={sidebarRefresh}
        onFile={onFile}
      />
    );
  else if (parts[0] === "posts" && ["delete", "report"].includes(parts[2]))
    main = (
      <PostLifecycle
        id={parts[1]}
        mode={parts[2] as "delete" | "report"}
        onBack={back}
        onDone={() => {
          refresh();
          go("/", true);
        }}
      />
    );
  else if (parts[0] === "posts" && parts[2] === "job-draft")
    main = <SourcingJobDraft id={parts[1]} onBack={back} />;
  else if (parts[0] === "posts")
    main = (
      <PostDetail
        key={`${parts[1]}:${scopedPost?.username || ""}`}
        id={parts[1]}
        username={scopedPost?.username}
        actions={actions}
        bootstrap={data}
        onBack={back}
      />
    );
  else if (communityArea) main = <CommunityMain {...communityProps} />;
  else if (parts[0] === "drafts")
    main = (
      <NetworkDrafts
        bootstrap={data}
        onNavigate={go}
        onRefresh={sidebarRefresh}
        revision={revision}
      />
    );
  else if (parts[0] === "notifications")
    main = (
      <NetworkNotifications
        settings={parts[1] === "settings"}
        onNavigate={go}
        onRead={sidebarRefresh}
      />
    );
  else if (parts[0] === "reports" && data.viewer.is_platform_admin)
    main = <PlatformReports onPost={actions.onPost} />;
  else if (parts[0] === "companies" && parts[1])
    main = (
      <CompanyPosts
        key={parts[1]}
        id={parts[1]}
        bootstrap={data}
        revision={revision}
        actions={actions}
        onCompose={() => onCompose()}
        onCompany={setCompanyContext}
      />
    );
  else
    main = (
      <NetworkFeed
        bootstrap={data}
        mode={parts[0] === "saved" ? "saved" : "all"}
        revision={revision}
        actions={actions}
        onCompose={(personal) => onCompose({personal})}
      />
    );
  const navItems = [
    { to: "/", label: "Feed", icon: MessageSquare },
    { to: "/rfps", label: "RFPs", icon: FileText },
    { to: "/communities", label: "Communities", icon: Compass },
    { to: "/saved", label: "Saved posts", icon: Bookmark },
    {
      to: "/drafts",
      label: "Drafts",
      icon: FilePenLine,
      count: data.draft_count,
    },
    {
      to: "/notifications",
      label: "Notifications",
      icon: Bell,
      count: data.unread_count,
    },
  ];
  const active = (to: string) =>
    to === "/"
      ? path === "/"
      : to === "/communities"
        ? path === "/communities"
        : path.startsWith(to);
  const defaultContext = <NetworkContext data={data} go={go} />;
  if (task)
    return (
      <div
        className={`nw-root nw-task-root ${parts[0] === "files" ? "nw-full-file" : ""}`}
      >
        <div className="nw-task-scroll" ref={content}>
          {communityArea ? (
            <div className="nw-task-page">
              <CommunityMain {...communityProps} />
            </div>
          ) : (
            <Suspense fallback={<NetworkState loading />}>{main}</Suspense>
          )}
        </div>
      </div>
    );
  const isFeed = path === "/" || parts[0] === "saved";
  const mobileItems = [...navItems];
  if (spaces.enabled) mobileItems.splice(2, 0, { to: "/spaces", label: "Spaces", icon: AudioLines });
  const mobileNavigation = (
    <SectionNav className="nw-mobile-tabs" label="Network sections" active={path}>
      {mobileItems.map(({ to, label, icon: Icon, count }) => (
        <button
          key={to}
          aria-current={active(to) ? "page" : undefined}
          onClick={() => go(to)}
        >
          <Icon size={16} />
          {label}
          {!!count && <small>{count}</small>}
        </button>
      ))}
    </SectionNav>
  );
  return (
    <CompanyRecommendationsProvider
      key={`${data.viewer.id}:${data.viewer.company?.id || "personal"}`}
      bootstrap={data}
    >
      <div className="nw-root">
        <div
          className={`nw-workspace nw-approved-shell ${isFeed ? "nw-feed-workspace" : ""} ${rfpArea ? "nw-rfp-workspace" : ""} ${parts[0] === "spaces" ? "nw-spaces-workspace" : ""} ${spaces.current && spaces.dockOpen && parts[0] !== "spaces" ? "nw-with-space" : ""}`}
        >
          <aside className="nw-sidebar nw-panel">
            {data.viewer.company && (
              <Link
                className="nw-sidebar-identity"
                to={companyPath(data.viewer.company)}
              >
                <CompanyLogo company={data.viewer.company} size={40} />
                <span>
                  <strong>{data.viewer.company.name}</strong>
                  <small>
                    {data.viewer.company.tagline || "Your working network"}
                  </small>
                </span>
              </Link>
            )}
            {!data.viewer.company && data.viewer.id && (
              <Link className="nw-sidebar-identity" to="/account/profile">
                <Avatar name={data.viewer.name} imageUrl={data.viewer.avatar_url} className="nw-person-avatar" />
                <span><strong>{data.viewer.name}</strong><small>@{data.viewer.username}</small></span>
              </Link>
            )}
            <h2 className="nw-sr">Network</h2>
            <nav aria-label="Network">
              {navItems.slice(0, 4).map(({ to, label, icon: Icon }) => (
                <button
                  key={to}
                  className="nw-side-link"
                  aria-current={active(to) ? "page" : undefined}
                  onClick={() => go(to)}
                >
                  <Icon size={18} />
                  <span>{label}</span>
                </button>
              ))}
              {spaces.enabled && (
                <button
                  className="nw-side-link"
                  aria-current={parts[0] === "spaces" ? "page" : undefined}
                  onClick={() => go("/spaces")}
                >
                  <AudioLines size={18} />
                  <span>Spaces</span>
                </button>
              )}
            </nav>
            {data.viewer.company && <GetVerifiedLink />}
            <div className="nw-side-section">
              <h3>
                {session.user ? "Your communities" : "Explore communities"}
              </h3>
              {data.communities.length ? (
                data.communities.map((c) => (
                  <button
                    className="nw-side-link"
                    key={c.id}
                    aria-current={
                      path.startsWith(`/communities/${c.id}`)
                        ? "page"
                        : undefined
                    }
                    onClick={() => go(`/communities/${c.id}`)}
                  >
                    <Users size={18} />
                    <span>
                      {c.name}
                      {c.membership?.status === "pending" && (
                        <small>Request pending</small>
                      )}
                    </span>
                  </button>
                ))
              ) : (
                <p className="nw-muted">Join a community to keep it here.</p>
              )}
            </div>
            <div className="nw-side-section nw-side-tools">
              {data.viewer.can_host && (
                <button
                  className="nw-side-link"
                  onClick={() => go("/communities/new")}
                >
                  <Plus size={18} />
                  Create a community
                </button>
              )}
              {data.viewer.company && (
                <Link
                  className="nw-side-link"
                  to={companyPath(data.viewer.company)}
                >
                  <Building2 size={18} />
                  Your company page
                </Link>
              )}
            </div>
            <div className="nw-side-lower">
              {navItems.slice(4).map(({ to, label, icon: Icon, count }) => (
                <button
                  key={to}
                  className="nw-side-link"
                  aria-current={active(to) ? "page" : undefined}
                  onClick={() => go(to)}
                >
                  <Icon size={16} />
                  <span>{label}</span>
                  {!!count && <small>{count}</small>}
                </button>
              ))}
              {data.viewer.is_platform_admin && (
                <button
                  className="nw-side-link"
                  aria-current={path === "/reports" ? "page" : undefined}
                  onClick={() => go("/reports")}
                >
                  <Flag size={16} />
                  Reported posts
                </button>
              )}
              {data.viewer.company && (
                <Link
                  className="nw-side-manage"
                  to="/settings/profile/overview"
                >
                  Manage your company
                  <ArrowRight size={13} />
                </Link>
              )}
            </div>
          </aside>
          {mobileNavigation}
          <main
            className="nw-main nw-content"
            onScroll={(event) =>
              scrolls.current.set(path, event.currentTarget.scrollTop)
            }
            ref={content}
            tabIndex={-1}
            aria-label="Network content"
          >
            {isFeed && data.viewer.company && (
              <GetVerifiedLink className="get-verified-mobile" />
            )}
            {isFeed && path === "/" && spaces.enabled && (
              <Suspense fallback={null}>
                <SpacesFeedStrip />
              </Suspense>
            )}
            {main}
          </main>
          <aside
            className={`nw-context ${spaces.current && spaces.dockOpen && parts[0] !== "spaces" ? "is-space-companion" : ""}`}
          >
            {spaces.current && spaces.dockOpen && parts[0] !== "spaces" ? (
              <Suspense fallback={null}>
                <SpacesCompanion />
              </Suspense>
            ) : (
              <>
                {communityArea && parts[1] ? (
                  <CommunityAside {...communityProps} />
                ) : parts[0] === "companies" && companyContext ? (
                  <CompanyContext company={companyContext} />
                ) : (
                  <>
                    {rfpArea && <RfpContext go={go} />}
                    {session.user ? (
                      <CompanySuggestions
                        bootstrap={data}
                        onRefresh={sidebarRefresh}
                      />
                    ) : (
                      <section className="nw-panel nw-guest-invitation">
                        <h2>Be part of the conversation.</h2>
                        <p>
                          Share your work, follow solar companies and meet your
                          next project partner.
                        </p>
                        <button
                          className="nw-button nw-primary"
                          onClick={() =>
                            signIn(
                              location.pathname + location.search,
                              "register",
                            )
                          }
                        >
                          Sign up
                        </button>
                        <button
                          className="nw-text"
                          onClick={() =>
                            signIn(location.pathname + location.search)
                          }
                        >
                          Already a member? Sign in
                        </button>
                      </section>
                    )}
                    {!rfpArea && defaultContext}
                  </>
                )}
                <footer className="nw-right-footer">
                  <Link to="/network/posts">Browse discussions</Link>
                  <Link to="/providers/types">Company types</Link>
                  <Link to="/guides">Solar guides</Link>
                  <Link to="/our-story">About Colabb</Link>
                  <Link to="/help">Help & support</Link>
                  <p>© Colabb · A Sunhub company</p>
                </footer>
              </>
            )}
          </aside>
        </div>
      </div>
    </CompanyRecommendationsProvider>
  );
}
function RfpContext({ go }: { go: (path: string) => void }) {
  return (
    <section className="nw-panel nw-rfp-context">
      <span className="nw-badge">Complex work. A clear brief.</span>
      <h2>Bring the right expertise to the table.</h2>
      <p>
        Define the scope, set your submission requirements and invite companies
        to propose an approach.
      </p>
      <button className="nw-button nw-primary" onClick={() => go("/rfps/new")}>
        <Plus size={16} />
        Post an RFP
      </button>
      <hr />
      <p>Have a straightforward piece of work?</p>
      <Link className="nw-text" to="/jobs/new">
        Post a job instead
        <ArrowRight size={14} />
      </Link>
    </section>
  );
}

function NetworkContext({
  data,
  go,
}: {
  data: NetworkBootstrap;
  go: (path: string) => void;
}) {
  return (
    <>
      <section className="nw-panel">
        <h2>
          {data.viewer.id ? "From your communities" : "Community conversations"}
        </h2>
        {data.communities.slice(0, 4).map((c) => (
          <button
            className="nw-context-community"
            key={c.id}
            onClick={() => go(`/communities/${c.id}`)}
          >
            <Users size={19} />
            <span>
              <strong>{c.name}</strong>
              <small>{c.description}</small>
            </span>
            <ArrowRight size={15} />
          </button>
        ))}
        <button className="nw-text" onClick={() => go("/communities")}>
          Explore communities
          <ArrowRight size={16} />
        </button>
      </section>
    </>
  );
}
function CompanyContext({ company }: { company: NetworkCompany }) {
  return (
    <section className="nw-panel">
      <h2>About {company.name}</h2>
      <p>
        {company.description ||
          company.tagline ||
          "See this company’s services, work and credentials on its profile."}
      </p>
      {company.location && <p className="nw-muted">{company.location}</p>}
      <Link className="nw-text" to={companyPath(company)}>
        View company profile
        <ArrowRight size={16} />
      </Link>
    </section>
  );
}
function CompanyPosts({
  id,
  bootstrap,
  revision,
  actions,
  onCompose,
  onCompany,
}: {
  id: string;
  bootstrap: NetworkBootstrap;
  revision: number;
  actions: PostActions;
  onCompose: () => void;
  onCompany: (company: NetworkCompany) => void;
}) {
  const [company, setCompany] = useState<NetworkCompany | null>(null),
    [error, setError] = useState(""),
    [follow, setFollow] = useState(
      bootstrap.following_company_ids.includes(id),
    ),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    const c = new AbortController();
    api<{ company: NetworkCompany }>(`/companies/${encodeURIComponent(id)}`, {
      signal: c.signal,
    })
      .then((r) => {
        setCompany(r.company);
        onCompany(r.company);
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(networkError(e));
      });
    return () => c.abort();
  }, [id]);
  async function toggle() {
    if (actions.onRequireAccount) {
      actions.onRequireAccount(`/network/companies/${id}`);
      return;
    }
    setBusy(true);
    setError("");
    try {
      await networkPost(`/companies/${id}/follow`, { following: !follow });
      setFollow((v) => !v);
    } catch (e) {
      setError(networkError(e));
    } finally {
      setBusy(false);
    }
  }
  if (error && !company) return <NetworkState error={error} />;
  if (!company) return <NetworkState loading />;
  return (
    <>
      <header className="nw-panel nw-company-header">
        <CompanyLogo company={company} size={64} />
        <div>
          <h1>{company.name}</h1>
          <p>{company.tagline || company.location}</p>
        </div>
        <div className="nw-company-actions">
          {bootstrap.viewer.company?.id !== id && (
            <button className="nw-button" onClick={toggle} disabled={busy}>
              {follow ? (
                <>
                  <Check size={15} />
                  Following
                </>
              ) : (
                "+ Follow"
              )}
            </button>
          )}
          {company.on_colabb && (
            <CompanyMessageLink company={company} className="nw-button" />
          )}
          <Link className="nw-text" to={companyPath(company)}>
            Company profile
            <ArrowRight size={16} />
          </Link>
        </div>
      </header>
      <div className="nw-tabs">
        <span aria-current="page">Posts</span>
        <Link to={companyPath(company) + "#overview"}>
          Overview, services & reviews
          <ArrowRight size={14} />
        </Link>
      </div>
      <NetworkFeed
        bootstrap={bootstrap}
        companyId={id}
        revision={revision}
        actions={actions}
        onCompose={onCompose}
      />
      {error && <p className="nw-error">{error}</p>}
    </>
  );
}
