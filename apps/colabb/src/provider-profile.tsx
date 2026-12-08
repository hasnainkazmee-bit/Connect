import { ProfilePlaceholder } from "./profile-placeholder";
import { OnColabbMark } from "./on-colabb-mark";
import { CertificationBadge, isCompanyCertification, isNabcepPersonnel, NabcepPersonnelBadge } from "./certification-badge";
import { CompanyReviews } from "./reviews";
import { CompanyEvents } from "./company-events";
import { GoogleRating } from "./google-rating";
import { GoogleBusinessManager } from "./google-business-manager";
import "./brand/reputation.css";
import "./brand/profile-reference.css";
import "./brand/profile.css";
import "./network/styles.css";
import "./network/social-first.css";
import "./brand/social-company-workspace.css";
import { Logo } from "./identity";
import { useCompanyFollowing } from "./company-follow";
import { NetworkFeed } from "./network/feed";
import { NetworkState } from "./network/common";
import { BrandIcon } from "./brand/icons";
import { recordDate } from "./profile-records";
import { useEffect, useState, useRef, type FormEvent } from "react";
import {
  Link,
  useParams,
  useSearchParams,
  useLocation,
  useNavigate,
} from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  Building2,
  Share2,
  Check,
  Plus,
  Globe2,
  Users,
  FileBadge,
  ShieldCheck,
  ExternalLink,
  MapPin,
  Phone,
  Pencil,
  Star,
  Wrench,
} from "lucide-react";
import { api, post } from "./api";
import { useApp } from "./context";
import { CompanyMessageLink } from "./company-message-link";
import { projectsPath } from "./profile-projects";
import type { Company, Profile, Project } from "./types";
import {
  ProviderServices,
  ProviderProducts,
  ProviderCoverage,
  ProviderSources,
  type ProviderCapabilities,
} from "./provider-capabilities";

type Provider = Company & {
  trades: string[];
  project_types: string[];
  availability: string;
  crew_size: string;
  capacity: string;
  license_details: string;
  insurance_details: string;
  capabilities?: ProviderCapabilities | null;
  on_colabb?: boolean;
};
type Stats = {
  rating: number;
  reviewCount: number;
  completedJobs: number;
  distinctHirers: number;
  returningHirers: number;
  firstCompletedAt: string | null;
  milestones: {
    id: string;
    title: string;
    earned: boolean;
    earnedAt: string | null;
    count: number;
    target: number;
  }[];
  reviews: {
    id: string;
    rating: number;
    text: string;
    reviewer: string;
    reviewerLogo?: string;
    reviewerUsername?: string;
    reviewerRole?: string;
    jobTitle?: string;
    created_at: string;
  }[];
};
const list = (value: string) =>
  value
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter(Boolean);

export function ProviderProfilePage() {
  const p = useParams(),
    [params, setParams] = useSearchParams(),
    {
      company: mine,
      session,
      admin,
      open,
      revision,
      refresh,
      toast,
      signIn,
    } = useApp();
  const location = useLocation();
  const navigate = useNavigate();
  const follows = useCompanyFollowing();
  const [postRevision, setPostRevision] = useState(0);
  const slug = p.slug || p.username || p.id;
  const [profile, setProfile] = useState<Profile | null>(null),
    [provider, setProvider] = useState<Provider | null>(null),
    [stats, setStats] = useState<Stats | null>(null);
  const [coverFailed, setCoverFailed] = useState(false);
  const [activeSection, setActiveSection] = useState("overview");
  const [showInvite, setShowInvite] = useState(false),
    [inviting, setInviting] = useState(false);
  const [jobs, setJobs] = useState<{ id: string; title: string }[]>([]),
    [chosen, setChosen] = useState(""),
    [error, setError] = useState("");
  const [jobsLoading, setJobsLoading] = useState(false),
    [jobsError, setJobsError] = useState("");
  const loadedIdentity = useRef("");
  useEffect(() => {
    if (!slug) return;
    const controller = new AbortController();
    setError("");
    const identity = `${slug}:${session.user?.id || ""}:${mine?.id || ""}`;
    if (loadedIdentity.current !== identity) {
      setProfile(null);setProvider(null);setStats(null);setCoverFailed(false);setChosen("");setShowInvite(false);
      loadedIdentity.current = identity;
    }
    const options = { signal: controller.signal };
    // Optional work statistics must never block the company's identity or contact actions.
    void api<Stats>("/jobs/companies/" + encodeURIComponent(slug), options)
      .then(value => { if (!controller.signal.aborted) setStats(value); })
      .catch(() => {});
    void Promise.all([
      api<Profile>("/companies/" + encodeURIComponent(slug), options),
      api<{provider: Provider}>("/jobs/providers/" + encodeURIComponent(slug), options),
    ]).then(([a, b]) => {
      if (!controller.signal.aborted) { setProfile(a); setProvider(b.provider); }
    }).catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [slug, session.user?.id, mine?.id, revision]);
  useEffect(() => {
    setJobs([]);
    setChosen("");
    if (!mine || !admin) return;
    const controller = new AbortController();
    setJobsLoading(true);
    setJobsError("");
    api<{
      jobs: {
        id: string;
        title: string;
        hiring_company_id: string;
        status: string;
      }[];
    }>("/jobs/mine", { signal: controller.signal })
      .then((v) =>
        setJobs(
          v.jobs.filter(
            (j) => j.hiring_company_id === mine.id && j.status === "open",
          ),
        ),
      )
      .catch((e) => {
        if (!controller.signal.aborted) setJobsError(e.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setJobsLoading(false);
      });
    return () => controller.abort();
  }, [mine?.id, admin]);
  useEffect(() => {
    const hash = location.hash.slice(1);
    const aliases: Record<string, string> = {
      about: "overview",
      products: "services",
      coverage: "services",
      projects: "recent-work",
      reviews: "company-reviews",
    };
    const section =
      aliases[hash] ||
      hash ||
      (params.get("tab") === "reviews" ? "company-reviews" : "");
    setActiveSection(
      [
        "posts",
        "overview",
        "services",
        "recent-work",
        "credentials",
        "company-reviews",
        "team",
      ].includes(section)
        ? section
        : session.user && provider?.on_colabb
          ? "posts"
          : "overview",
    );
  }, [
    location.hash,
    location.search,
    slug,
    provider?.on_colabb,
    session.user?.id,
  ]);
  useEffect(() => {
    if (
      params.get("action") === "invite" &&
      provider &&
      mine &&
      admin &&
      mine.id !== provider.id
    )
      setShowInvite(true);
  }, [params, provider?.id, mine?.id, admin]);
  const shareProfile = async () => {
    try {
      await navigator.clipboard.writeText(
        window.location.origin + "/" + (provider?.username || provider?.slug),
      );
      toast("Profile link copied");
    } catch {
      toast("Copy the profile link from your address bar.");
    }
  };
  const invite = async () => {
    if (!chosen || !provider) return;
    setInviting(true);
    try {
      await post("/jobs/" + chosen + "/invite", { companyIds: [provider.id] });
      toast("Invitation sent");
      setChosen("");
      setShowInvite(false);
      navigate(
        `/jobs/inbox?${new URLSearchParams({ job: chosen, provider: provider.id })}`,
      );
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setInviting(false);
    }
  };
  const c = provider,
    back = params.get("back");
  if (error)
    return (
      <div className="jobs-page">
        <p className="job-error">{error}</p>
        <Link to="/providers">Browse providers</Link>
      </div>
    );
  if (!c || !profile)
    return (
      <ProfilePlaceholder/>
    );
  const owner = mine?.id === c.id && admin;
  if (showInvite)
    return (
      <section className="colabb-invite-page pd-page">
        <button
          className="pd-quiet"
          onClick={() => {
            setShowInvite(false);
            const next = new URLSearchParams(params);
            next.delete("action");
            setParams(next);
          }}
        >
          <BrandIcon name="back" size={18} />
          Back to {c.name}
        </button>
        <p className="pd-eyebrow">START A WORKING CONVERSATION</p>
        <h1>Invite {c.name} to a job.</h1>
        <p>
          Choose the brief you want this company to respond to. Sending an
          invitation does not award the job.
        </p>
        {admin ? (
          <>
            {jobsLoading ? (
              <p role="status">Loading your open jobs…</p>
            ) : jobsError ? (
              <p role="alert">{jobsError}</p>
            ) : (
              <>
                <div className="colabb-invite-jobs">
                  {jobs.map((j) => (
                    <label key={j.id}>
                      <input
                        type="radio"
                        name="invite-job"
                        value={j.id}
                        checked={chosen === j.id}
                        onChange={() => setChosen(j.id)}
                      />
                      <span>{j.title}</span>
                    </label>
                  ))}
                </div>
                {jobs.length ? (
                  <button
                    className="pd-btn pd-primary"
                    disabled={!chosen || inviting}
                    onClick={() => void invite()}
                  >
                    {inviting ? "Sending…" : "Send invitation"}
                    <BrandIcon name="invite-company" size={18} />
                  </button>
                ) : (
                  <>
                    <p>
                      Post a job first, then invite this company to send a
                      proposal.
                    </p>
                    <Link className="pd-btn pd-primary" to="/jobs/new">
                      Post a job
                    </Link>
                  </>
                )}
              </>
            )}
          </>
        ) : (
          <p>Ask a company owner or administrator to send this invitation.</p>
        )}
      </section>
    );

  const cover =
    c.cover_url &&
    (c.is_demo ||
      !["/assets/solar.jpg", "/assets/office.jpg"].includes(c.cover_url))
      ? c.cover_url
      : "";
  const services = c.services.length ? c.services : c.trades;
  const credentials = profile.credentials || [];
  const hasCover = !!cover && !coverFailed;
  const hasWorkRecord = !!(
    stats?.completedJobs ||
    stats?.reviewCount ||
    stats?.returningHirers
  );
  const hasRecognition = !!(
    credentials.length ||
    profile.events?.length ||
    profile.licenses?.length ||
    profile.insurance?.length ||
    c.license_details ||
    c.insurance_details
  );
  const credentialLabel = {
    certification: "Certification",
    qualification: "Qualification",
    ranking: "Industry ranking",
    directory: "Directory listing",
    membership: "Membership",
  };
  return (
    <div className="jobs-page provider-profile editorial-profile provider-dossier pp-page colabb-profile social-profile">
      <Link
        className="job-back"
        to={
          back
            ? "/jobs/" +
              back +
              (params.get("from") === "matches"
                ? "/matches?page=" +
                  encodeURIComponent(params.get("matchPage") || "1") +
                  "&view=" +
                  (["confirmation", "needsConfirmation"].includes(
                    params.get("matchView") || "",
                  )
                    ? "confirmation"
                    : "matches")
                : "")
            : "/providers"
        }
      >
        <ArrowLeft size={16} />
        {back
          ? params.get("from") === "matches"
            ? "Back to matches"
            : "Back to job"
          : "Find companies"}
      </Link>
      <section
        className={`company-profile-header${hasCover ? "" : " company-profile-without-cover"}`}
      >
        {hasCover && (
          <div className="company-profile-cover">
            <img
              src={cover}
              alt={`${c.name} company cover`}
              onError={() => setCoverFailed(true)}
            />
          </div>
        )}
        <header className="company-profile-identity">
          <div className="pp-logo">
            <Logo company={c} />
          </div>
          <div className="company-profile-title">
            <div>
              <h1>{c.name}</h1>
              {c.on_colabb && (
                <Link to="/help/trust" className="company-membership-badge">
                  <OnColabbMark size={17} />
                  On Colabb
                </Link>
              )}
              {c.is_demo && (
                <span className="company-membership-badge">Demo</span>
              )}
            </div>
            {(c.tagline?.trim() || c.type?.trim()) && (
              <p>{c.tagline || c.type}</p>
            )}
            {(c.location || c.service_areas.length > 0) && (
              <span>
                <MapPin size={14} />
                {[c.location, c.service_areas.slice(0, 2).join(" · ")]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            )}
            {profile.social && (
              <div
                className="company-profile-social-counts"
                aria-label="Company network"
                aria-live="polite"
                aria-atomic="true"
              >
                <span title="Companies and individuals following this company">
                  <strong>{profile.social.followers.toLocaleString()}</strong>{" "}
                  {profile.social.followers === 1 ? "follower" : "followers"}
                </span>
                <span title="Companies followed by this team">
                  <strong>{profile.social.following.toLocaleString()}</strong> following
                </span>
              </div>
            )}
          </div>
          <div className="company-profile-actions">
            {!owner && mine?.id !== c.id && (
                <button
                  className="pd-btn pp-follow-button"
                  aria-pressed={follows.following.includes(c.id)}
                  disabled={!!follows.busy || follows.loading}
                  onClick={async () => {
                    if (!(await follows.toggle(c.id))) return;
                    try {
                      const social = await api<NonNullable<Profile["social"]>>(
                        `/companies/${c.id}/social`,
                      );
                      setProfile((current) =>
                        current?.company.id === c.id ? { ...current, social } : current,
                      );
                    } catch {
                      // Keep the confirmed follow if a count refresh fails.
                    }
                  }}
                >
                  {follows.following.includes(c.id) ? (
                    <Check size={16} />
                  ) : (
                    <Plus size={16} />
                  )}{" "}
                  {follows.following.includes(c.id) ? "Following" : "Follow"}
                </button>
            )}
            {owner ? (
              <Link
                className="pd-btn pd-primary"
                to="/settings/profile/overview"
              >
                <Pencil size={16} />
                Edit profile
              </Link>
            ) : c.on_colabb && mine?.id !== c.id ? (
              <>
                <CompanyMessageLink
                  company={c}
                  className="pd-btn pd-primary"
                  compact
                />
              </>
            ) : c.listing_status === "unclaimed" ? (
              <>
                {c.website && (
                  <a
                    className="pd-btn"
                    href={c.website}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Visit website <ArrowUpRight size={16} />
                  </a>
                )}
                <div className="company-unclaimed-note">
                  Public company listing
                  <br />
                  <Link to={"/claim/" + (c.username || c.slug)}>
                    Is this your company?
                  </Link>
                </div>
              </>
            ) : null}
            <button
              className="company-share"
              aria-label="Share company profile"
              title="Share company profile"
              onClick={() => void shareProfile()}
            >
              <Share2 size={18} />
            </button>
          </div>
        </header>
        {(hasWorkRecord ||
          c.availability ||
          services.length > 0 ||
          c.service_areas.length > 0) && (
          <div className="company-profile-evidence">
            {!hasWorkRecord && services.length > 0 && (
              <a href="#services" onClick={() => setActiveSection("services")}>
                <strong>{services.length}</strong> services & offerings
              </a>
            )}
            {!hasWorkRecord && c.service_areas.length > 0 && (
              <a href="#coverage" onClick={() => setActiveSection("services")}>
                <MapPin size={15} />
                {c.service_areas.slice(0, 3).join(" · ")}
                {c.service_areas.length > 3
                  ? ` +${c.service_areas.length - 3} more`
                  : ""}
              </a>
            )}
            {!!stats?.completedJobs && (
              <span>
                <strong>{stats.completedJobs}</strong> jobs completed
              </span>
            )}
            {!!stats?.reviewCount && (
              <a
                href="#company-reviews"
                onClick={() => setActiveSection("company-reviews")}
              >
                <Star size={15} />
                <strong>{stats.rating.toFixed(1)}</strong>
                {stats.reviewCount} job reviews
              </a>
            )}
            {stats?.returningHirers ? (
              <span>
                <strong>{stats.returningHirers}</strong> returning hirers
              </span>
            ) : null}
            {c.availability && (
              <span>
                <CalendarDays size={15} />
                {c.availability}
              </span>
            )}
          </div>
        )}
        <nav className="pd-tabs pp-tabs" aria-label="Company profile sections">
          {[
            ["posts", "Posts"],
            ["overview", "About"],
            ["services", profile.productLines?.length ? "Products & services" : "Services"],
            [
              "recent-work",
              `Projects${profile.projects.length ? ` (${profile.projects.length})` : ""}`,
            ],
            ["credentials", "Credentials"],
            [
              "company-reviews",
              `Reviews${stats?.reviewCount ? ` (${stats.reviewCount})` : ""}`,
            ],
            ["team", "Team"],
          ].map(([section, label]) => (
            <a
              key={section}
              href={"#" + section}
              aria-current={activeSection === section ? "page" : undefined}
              onClick={() => setActiveSection(section)}
            >
              {label}
            </a>
          ))}
        </nav>
      </section>
      <div className="provider-profile-layout">
        <div className="provider-profile-content">
          {activeSection === "posts" && (
            <section
              className="pp-company-posts nw-root"
              id="posts"
              aria-label={`Posts from ${c.name}`}
            >
              {session.user ? (
                follows.bootstrap.data ? (
                  <NetworkFeed
                    bootstrap={follows.bootstrap.data}
                    companyId={c.id}
                    revision={postRevision}
                    onCompose={() =>
                      navigate(`/network/compose/${crypto.randomUUID()}`)
                    }
                    actions={{
                      onPost: (id) => navigate(`/network/posts/${id}`),
                      onFile: (file) =>
                        navigate(
                          `/network/files/${file.id}?${new URLSearchParams({ name: file.name, type: file.mime_type })}`,
                          {
                            state: {
                              networkFileOrigin: location.pathname + "#posts",
                            },
                          },
                        ),
                      onNavigate: (path) =>
                        navigate(
                          path.startsWith("/network")
                            ? path
                            : `/network${path}`,
                        ),
                      onChanged: () => setPostRevision((value) => value + 1),
                    }}
                  />
                ) : (
                  <NetworkState
                    loading={follows.bootstrap.loading}
                    error={follows.bootstrap.error}
                    retry={follows.bootstrap.retry}
                  />
                )
              ) : (
                <NetworkState title={`Follow the work at ${c.name}`}>
                  <p>
                    Sign in to read company posts, join the conversation and
                    follow their latest work.
                  </p>
                  <button
                    className="nw-button nw-primary"
                    onClick={() => signIn(location.pathname + "#posts")}
                  >
                    Sign in to see posts
                    <ArrowRight size={17} />
                  </button>
                </NetworkState>
              )}
            </section>
          )}
          {activeSection === "company-reviews" && hasWorkRecord && (
            <section className="profile-editorial-section pp-scorecard">
              <p className="pd-eyebrow">WORK ON COLABB</p>
              <h2>A record of work together.</h2>
              <div className="colabb-scorecard">
                {!!stats?.completedJobs && (
                  <div>
                    <strong>{stats.completedJobs}</strong>
                    <span>Completed jobs</span>
                  </div>
                )}
                {!!stats?.returningHirers && (
                  <div>
                    <strong>{stats.returningHirers}</strong>
                    <span>Returning hirers</span>
                  </div>
                )}
                {!!stats?.reviewCount && (
                  <div>
                    <strong>{stats.rating.toFixed(1)}</strong>
                    <span>{stats.reviewCount} job reviews</span>
                  </div>
                )}
              </div>
              {stats?.completedJobs ? (
                <p className="pp-record-source">
                  Final work accepted by the hiring company. Returning hirers
                  have completed at least two jobs with this provider.
                </p>
              ) : (
                <p className="pp-record-source">
                  The company’s Colabb work record starts with its first
                  completed job. Past project examples are shown separately.
                </p>
              )}
              {stats?.milestones
                ?.filter((m) => m.earned)
                .map((m) => (
                  <div key={m.id} className="colabb-milestone">
                    <img
                      src={
                        "/brand/badges/" +
                        ({
                          "first-job": "first-job-completed",
                          "five-jobs": "ten-jobs-completed",
                          "ten-jobs": "ten-jobs-completed",
                          "five-returning-hirers": "five-returning-hirers",
                        }[m.id] || "first-job-completed") +
                        ".svg"
                      }
                      alt=""
                    />
                    <div>
                      <strong>{m.title}</strong>
                      <p>
                        Milestone reached
                        {m.earnedAt
                          ? ` · ${new Date(m.earnedAt).toLocaleDateString(undefined, { month: "short", year: "numeric" })}`
                          : ""}
                      </p>
                    </div>
                  </div>
                ))}
            </section>
          )}

          <section
            className="profile-editorial-section"
            id="overview"
            hidden={activeSection !== "overview"}
            data-profile-section
          >
            <h2>About {c.name}</h2>
            {c.description || c.tagline ? (
              <p className="provider-about">{c.description || c.tagline}</p>
            ) : (
              <p className="job-muted">
                {owner
                  ? "Tell companies about your team and the work you take on."
                  : `${c.name}${c.location ? " is based in " + c.location : " has a public company profile"}. Detailed company information hasn’t been added yet.`}
              </p>
            )}
            <dl className="company-about-facts">
              {c.location && (
                <div>
                  <dt>Based in</dt>
                  <dd>{c.location}</dd>
                </div>
              )}
              {c.type?.trim() && (
                <div>
                  <dt>Business type</dt>
                  <dd>{c.type}</dd>
                </div>
              )}
              {c.employee_count && (
                <div>
                  <dt>Company size</dt>
                  <dd>{c.employee_count}</dd>
                </div>
              )}
              {c.crew_size && (
                <div>
                  <dt>Team</dt>
                  <dd>{c.crew_size}</dd>
                </div>
              )}
              {c.established && (
                <div>
                  <dt>Founded</dt>
                  <dd>{c.established}</dd>
                </div>
              )}
              {c.phone && (
                <div>
                  <dt>Phone</dt>
                  <dd>
                    <a href={"tel:" + c.phone.replace(/[^+\d]/g, "")}>
                      <Phone size={14} />
                      {c.phone}
                    </a>
                  </dd>
                </div>
              )}
              {c.website && (
                <div>
                  <dt>Website</dt>
                  <dd>
                    <a href={c.website} target="_blank" rel="noreferrer">
                      {c.website.replace(/^https?:\/\//, "").replace(/\/$/, "")}
                      <ArrowUpRight size={14} />
                    </a>
                  </dd>
                </div>
              )}
            </dl>
            {c.capabilities && <ProviderSources data={c.capabilities} />}
          </section>
          {profile.productLines?.length ||
          c.capabilities?.services.length ||
          services.length ||
          c.project_types.length ? (
            <section
              className="profile-editorial-section"
              id="services"
              hidden={activeSection !== "services"}
              data-profile-section
            >
              <h2>{profile.productLines?.length ? "Products & services" : "Services"}</h2>
              {!!profile.productLines?.length && (
                <div className="company-product-lines">
                  <p className="muted">Manufacturing details apply to the named product line. Check the exact model before ordering.</p>
                  {profile.productLines.map((line) => (
                    <article key={line.key} className="company-product-line">
                      <span className="company-product-category">{line.category === "solar-modules" ? "Solar panels" : line.category === "battery-storage" ? "Battery storage" : "Inverters"}</span>
                      <h3>{line.name}</h3>
                      <p>{line.detail}</p>
                      {line.origin_note && <p><strong>Manufacturing origin:</strong> {line.origin_note}</p>}
                      <div className="company-product-sources">
                        <a href={line.source_url} target="_blank" rel="noopener noreferrer">Product details <ArrowUpRight size={14} /></a>
                        {line.origin_source_url && line.origin_source_url !== line.source_url && <a href={line.origin_source_url} target="_blank" rel="noopener noreferrer">Origin source <ArrowUpRight size={14} /></a>}
                      </div>
                    </article>
                  ))}
                </div>
              )}
              {c.capabilities?.services.length ? (
                <ProviderServices data={c.capabilities} />
              ) : (
                services.length > 0 && (
                  <div className="provider-service-list" aria-label="Services">
                    {services.map((service, i) => (
                      <div key={service}>
                        <span>{String(i + 1).padStart(2, "0")}</span>
                        <h3>{service}</h3>
                      </div>
                    ))}
                  </div>
                )
              )}
              {c.project_types.length > 0 && (
                <div className="provider-project-types">
                  <span>Project types</span>
                  <p>{c.project_types.join(" · ")}</p>
                </div>
              )}
            </section>
          ) : null}
          {activeSection === "services" &&
            !(
              profile.productLines?.length ||
              c.capabilities?.services.length ||
              services.length ||
              c.capabilities?.products.length ||
              c.project_types.length
            ) && (
              <section className="profile-editorial-section pp-tab-empty">
                <h2>Services</h2>
                <p>
                  Detailed services haven’t been added yet. Contact the company
                  to confirm the work it takes on.
                </p>
                {owner && (
                  <Link className="pd-quiet" to="/settings/profile/services">
                    Add services
                    <BrandIcon name="arrow-right" />
                  </Link>
                )}
              </section>
            )}
          {c.capabilities && activeSection === "services" && (
            <ProviderProducts data={c.capabilities} />
          )}
          {c.capabilities?.coverage.length || c.service_areas.length ? (
            <section
              className="profile-editorial-section"
              id="coverage"
              hidden={activeSection !== "services"}
              data-profile-section
            >
              <h2>
                {c.capabilities ? "Service & supply areas" : "Where we work"}
              </h2>
              {c.location && (
                <p className="provider-based-in">
                  <MapPin size={16} />
                  {c.location}
                </p>
              )}
              {c.capabilities?.coverage.length ? (
                <ProviderCoverage data={c.capabilities} />
              ) : (
                c.service_areas.length > 0 && (
                  <div className="provider-area-list">
                    {c.service_areas.map((area) => (
                      <span key={area}>{area}</span>
                    ))}
                  </div>
                )
              )}
            </section>
          ) : null}

          {true && (
            <section
              className="profile-editorial-section"
              id="recent-work"
              hidden={activeSection !== "recent-work"}
              data-profile-section
            >
              <div className="profile-section-heading">
                <div>
                  <span className="editorial-label">
                    EXPERIENCE IN THE FIELD
                  </span>
                  <h2>Recent work</h2>
                </div>
                {owner && (
                  <Link
                    className="jobs-button jobs-secondary"
                    to={projectsPath + "/new"}
                  >
                    Add project <ArrowRight size={16} />
                  </Link>
                )}
              </div>
              {!profile.projects.length && (
                <p className="job-muted">
                  {owner
                    ? "Show what your team has delivered. Add project photos, scope, and location."
                    : "This company hasn’t added project examples yet."}
                </p>
              )}
              <div className="provider-work-grid">
                {profile.projects.map((project) => (
                  <article
                    key={project.id}
                    className={project.image_url ? "" : "project-without-image"}
                  >
                    <button
                      className="provider-project-open"
                      onClick={() =>
                        open(
                          <ProviderProject
                            project={project}
                            demo={!!c.is_demo}
                          />,
                        )
                      }
                      aria-label={`View project: ${project.name}`}
                    >
                      {project.image_url && (
                        <div className="provider-project-photo">
                          <img
                            src={project.image_url}
                            alt={project.name}
                            loading="lazy"
                            onError={(e) => {
                              e.currentTarget.parentElement!.style.display =
                                "none";
                            }}
                          />
                          <span>
                            <ArrowUpRight size={20} />
                          </span>
                        </div>
                      )}
                      <span className="provider-project-caption">
                        <small>
                          {[
                            project.location,
                            project.size,
                            project.completed_year,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </small>
                        <strong>{project.name}</strong>
                        <span>{project.description}</span>
                        {!project.image_url && (
                          <span className="project-open-link">
                            View project <ArrowRight size={16} />
                          </span>
                        )}
                      </span>
                    </button>
                    {owner && (
                      <Link
                        className="job-text-button"
                        to={projectsPath + "/" + project.id}
                      >
                        Edit project
                      </Link>
                    )}
                  </article>
                ))}
              </div>
            </section>
          )}
          {activeSection === "credentials" &&
            !(
              profile.licenses?.length ||
              profile.insurance?.length ||
              credentials.length ||
              c.license_details ||
              c.insurance_details
            ) && (
              <section className="profile-editorial-section pp-tab-empty">
                <h2>Credentials</h2>
                <p>
                  This company hasn’t added licenses, certifications or
                  insurance details yet.
                </p>
                {owner && (
                  <Link className="pd-quiet" to="/settings/profile/credentials">
                    Add credentials
                    <BrandIcon name="arrow-right" />
                  </Link>
                )}
              </section>
            )}
          {(!!profile.licenses?.length ||
            !!profile.insurance?.length ||
            credentials.length > 0 ||
            c.license_details ||
            c.insurance_details) && (
            <section
              className="profile-editorial-section"
              id="credentials"
              hidden={activeSection !== "credentials"}
              data-profile-section
            >
              <span className="editorial-label">
                QUALIFICATIONS & COMPANY DETAILS
              </span>
              <h2>Credentials</h2>
              <div className="provider-credential-list">
                {credentials.map((credential) => (
                  <div key={credential.id}>
                    {isNabcepPersonnel(credential) ? <NabcepPersonnelBadge /> : isCompanyCertification(credential) ? <CertificationBadge /> : <FileBadge size={22} />}
                    <div>
                      <small>{credentialLabel[credential.category]} · {credential.evidence_basis === "issuer" ? "Issuer source" : credential.evidence_basis === "company" ? "Company-reported" : "Directory source"}</small>
                      {credential.source_url ? (
                        <a
                          href={credential.source_url}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <h3>{credential.title}</h3>
                          <ArrowUpRight size={16} />
                        </a>
                      ) : (
                        <h3>{credential.title}</h3>
                      )}
                      <p>
                        {[
                          credential.organization,
                          credential.scope !== "company"
                            ? credential.scope_detail
                            : "",
                          credential.credential_number,
                          credential.valid_until
                            ? (credential.valid_until <
                              new Date().toLocaleDateString("en-CA")
                                ? "Expired "
                                : "Expires ") +
                              recordDate(credential.valid_until)
                            : credential.period,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
              <div className="provider-credential-list">
                {profile.licenses?.map((r) => (
                  <div key={r.id}>
                    <FileBadge size={22} />
                    <div>
                      <small>License · {r.jurisdiction}</small>
                      <h3>
                        {r.license_type}
                        {r.classification ? " · " + r.classification : ""}
                      </h3>
                      <p>
                        #{r.license_number} · {r.authority}
                      </p>
                      <p>{r.holder}</p>
                      {r.expires_on && (
                        <p>
                          {r.expires_on < new Date().toLocaleDateString("en-CA")
                            ? "Expired"
                            : "Expires"}{" "}
                          {recordDate(r.expires_on)}
                        </p>
                      )}
                      {r.verification_url && (
                        <a
                          href={r.verification_url}
                          target="_blank"
                          rel="noreferrer"
                        >
                          View license <ArrowUpRight size={15} />
                        </a>
                      )}
                    </div>
                  </div>
                ))}
                {profile.insurance?.map((r) => (
                  <div key={r.id}>
                    <ShieldCheck size={22} />
                    <div>
                      <small>Insurance</small>
                      <h3>{r.coverage_type}</h3>
                      <p>{r.insurer}</p>
                      {r.coverage_limit && (
                        <p>
                          {new Intl.NumberFormat(undefined, {
                            style: "currency",
                            currency: r.currency,
                            maximumFractionDigits: 0,
                          }).format(r.coverage_limit)}{" "}
                          {
                            {
                              per_occurrence: "per occurrence",
                              aggregate: "total policy limit",
                              statutory: "statutory coverage",
                              "": "",
                            }[r.limit_basis]
                          }
                        </p>
                      )}
                      <p>
                        {r.expires_on < new Date().toLocaleDateString("en-CA")
                          ? "Expired"
                          : "Expires"}{" "}
                        {recordDate(r.expires_on)}
                      </p>
                      {r.verification_url && (
                        <a
                          href={r.verification_url}
                          target="_blank"
                          rel="noreferrer"
                        >
                          View coverage <ArrowUpRight size={15} />
                        </a>
                      )}
                    </div>
                  </div>
                ))}
              </div>
              {c.license_details && (
                <div className="profile-detail-row">
                  <b>License details</b>
                  <p>{c.license_details}</p>
                </div>
              )}
              {c.insurance_details && (
                <div className="profile-detail-row">
                  <b>Insurance</b>
                  <p>{c.insurance_details}</p>
                </div>
              )}
            </section>
          )}
          {activeSection === "team" && (
            <section className="profile-editorial-section" id="team">
              <p className="pd-eyebrow">THE PEOPLE BEHIND THE WORK</p>
              <h2>Company team</h2>
              {profile.team.length ? (
                <div className="pp-people">
                  {profile.team.map((person) => (
                    <article className="pp-person" key={person.id}>
                      <span className="pp-person-avatar">
                        {person.name
                          .split(" ")
                          .map((n) => n[0])
                          .slice(0, 2)
                          .join("")}
                      </span>
                      <div>
                        <h3>{person.name}</h3>
                        {person.title && <p>{person.title}</p>}
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
                <p className="job-muted">
                  Team details haven’t been added yet.
                </p>
              )}
              {owner && (
                <Link className="pd-btn" to="/settings/profile/team">
                  <BrandIcon name="invite" size={18} />
                  Manage team
                </Link>
              )}
            </section>
          )}
          <section
            className="profile-editorial-section"
            id="company-reviews"
            hidden={activeSection !== "company-reviews"}
            data-profile-section
          >
            <span className="editorial-label">WORKING TOGETHER</span>
            <h2>Colabb job reviews</h2>
            {stats && stats.reviewCount > 0 ? (
              <>
                <div className="provider-review-summary">
                  <strong>{stats.rating.toFixed(1)}</strong>
                  <div>
                    <Star size={20} fill="currentColor" />
                    <span>
                      {stats.reviewCount} reviews · {stats.completedJobs}{" "}
                      completed jobs
                    </span>
                  </div>
                </div>
                {stats.reviews.map((review) => (
                  <article className="provider-review" key={review.id}>
                    <div>
                      <div className="colabb-reviewer">
                        {review.reviewerLogo && (
                          <img src={review.reviewerLogo} alt="" />
                        )}
                        <div>
                          {review.reviewerUsername ? (
                            <Link to={"/" + review.reviewerUsername}>
                              {review.reviewer}
                            </Link>
                          ) : (
                            <b>{review.reviewer}</b>
                          )}
                          <small>
                            {review.created_at
                              ? new Date(review.created_at).toLocaleDateString()
                              : ""}{" "}
                            · Completed job
                          </small>
                        </div>
                      </div>
                      <span>
                        <Star size={14} fill="currentColor" /> {review.rating}/5
                      </span>
                    </div>
                    {review.jobTitle && (
                      <p className="colabb-review-job">
                        <BrandIcon name="work" size={16} />
                        {review.jobTitle}
                      </p>
                    )}
                    <p>{review.text}</p>
                  </article>
                ))}
              </>
            ) : (
              <p className="job-muted">No Colabb job reviews yet.</p>
            )}
          </section>
          {activeSection === "company-reviews" && (
            <>
              <section className="profile-editorial-section">
                <p className="pd-eyebrow">CUSTOMER EXPERIENCES</p>
                <CompanyReviews target={c} />
              </section>
              <section className="profile-editorial-section">
                <p className="pd-eyebrow">GOOGLE MAPS</p>
                <h2>Google rating</h2>
                <GoogleRating
                  companyId={c.id}
                  companyName={c.name}
                  location={c.location || ""}
                />
                {owner && <GoogleBusinessManager />}
              </section>
            </>
          )}
        </div>
        <aside className="provider-company-aside company-info-rail">
          <section className="provider-aside-section">
            <h2>Work & services</h2>
            {services.length ? (
              <div className="company-rail-services">
                {services.slice(0, 4).map((service) => (
                  <span key={service}>
                    <Check size={16} />
                    {service}
                  </span>
                ))}
              </div>
            ) : (
              <p className="company-muted-copy">
                Contact the company to confirm its services.
              </p>
            )}
            {(c.service_areas.length > 0 || c.location) && (
              <p className="company-rail-fact">
                <MapPin size={16} />
                {c.service_areas.length
                  ? c.service_areas.slice(0, 3).join(" · ")
                  : c.location}
              </p>
            )}
            {c.availability && (
              <p className="company-rail-fact">
                <CalendarDays size={16} />
                {c.availability}
              </p>
            )}
            {c.capacity && <p className="company-muted-copy">{c.capacity}</p>}
            {owner && (
              <Link
                className="pd-quiet company-availability-edit"
                to="/settings/profile/coverage"
              >
                <CalendarDays size={14} />
                Update availability
              </Link>
            )}
            {(services.length > 0 || c.service_areas.length > 0) && (
              <a
                href="#services"
                className="pd-quiet"
                onClick={() => setActiveSection("services")}
              >
                See services & service area
                <ArrowRight size={14} />
              </a>
            )}
            {c.on_colabb && mine?.id !== c.id && (
              <button
                className="pd-btn company-invite-action"
                onClick={() => {
                  if (!mine) {
                    const next = new URLSearchParams(params);
                    next.set("action", "invite");
                    signIn(location.pathname + "?" + next.toString());
                  } else setShowInvite(true);
                }}
              >
                <BrandIcon name="invite-company" size={17} />
                Invite to a job
              </button>
            )}
          </section>
          {mine?.id !== c.id && <section className="provider-aside-section company-access-note">
            <h2>{c.on_colabb ? "Work here?" : "Manage this company"}</h2>
            <p className="company-muted-copy">{c.on_colabb ? "Request access to your company’s team. An owner or administrator will review it." : "This is a researched directory listing. Claim the profile to receive messages, invite your team and respond to work."}</p>
            <Link className="pd-btn" to={c.on_colabb ? `/join-company?company=${c.id}` : `/claim/${c.username || c.slug}`}>{c.on_colabb ? "Request to join the team" : "Claim this company"}<ArrowRight size={15}/></Link>
          </section>}
          {hasRecognition && (
            <section className="provider-aside-section">
              <h2>Credentials & recognition</h2>
              {credentials.slice(0, 3).map((credential) => (
                <details
                  key={credential.id}
                  className="company-credential-detail"
                >
                  <summary>
                    {isNabcepPersonnel(credential) ? <NabcepPersonnelBadge /> : isCompanyCertification(credential) ? <CertificationBadge /> : <FileBadge size={18} />}
                    <span>
                      <strong>{credential.title}</strong>
                      <small>
                        {credential.scope === "personnel"
                          ? "Personnel qualification"
                          : credential.scope === "product"
                            ? "Product certification"
                            : credentialLabel[credential.category]}
                        {" · "}{credential.evidence_basis === "issuer" ? "Issuer source" : credential.evidence_basis === "company" ? "Company-reported" : "Directory source"}
                      </small>
                    </span>
                    <ArrowRight size={15} />
                  </summary>
                  <div>
                    {credential.organization && (
                      <p>{credential.organization}</p>
                    )}
                    {credential.scope_detail && (
                      <p>{credential.scope_detail}</p>
                    )}
                    {credential.credential_number && (
                      <p>Credential: {credential.credential_number}</p>
                    )}
                    {credential.valid_until && (
                      <p>
                        {credential.valid_until <
                        new Date().toLocaleDateString("en-CA")
                          ? "Expired"
                          : "Expires"}{" "}
                        {recordDate(credential.valid_until)}
                      </p>
                    )}
                    {credential.source_url && (
                      <a
                        href={credential.source_url}
                        target="_blank"
                        rel="noreferrer"
                      >
                        View source
                        <ArrowUpRight size={13} />
                      </a>
                    )}
                  </div>
                </details>
              ))}
              <CompanyEvents events={profile.events} />
              {!credentials.length && !profile.events?.length && (
                <p className="company-muted-copy">
                  {[
                    profile.licenses?.length
                      ? `${profile.licenses.length} license ${profile.licenses.length === 1 ? "record" : "records"}`
                      : "",
                    profile.insurance?.length
                      ? `${profile.insurance.length} insurance ${profile.insurance.length === 1 ? "record" : "records"}`
                      : "",
                    c.license_details && !profile.licenses?.length
                      ? "License details available"
                      : "",
                    c.insurance_details && !profile.insurance?.length
                      ? "Insurance details available"
                      : "",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              )}
              {(credentials.length > 0 ||
                !!profile.licenses?.length ||
                !!profile.insurance?.length ||
                c.license_details ||
                c.insurance_details) && (
                <a
                  className="pd-quiet"
                  href="#credentials"
                  onClick={() => setActiveSection("credentials")}
                >
                  View all qualifications
                  <ArrowRight size={14} />
                </a>
              )}
            </section>
          )}
          {!!stats?.reviewCount && (
            <section className="provider-aside-section company-rail-review">
              <h2>
                <Star size={18} />
                {stats.rating.toFixed(1)} · {stats.reviewCount} job reviews
              </h2>
              {stats.reviews[0] && (
                <>
                  <blockquote>{stats.reviews[0].text}</blockquote>
                  <p>{stats.reviews[0].reviewer} · Completed job</p>
                </>
              )}
              <a
                href="#company-reviews"
                className="pd-quiet"
                onClick={() => setActiveSection("company-reviews")}
              >
                Read reviews
                <ArrowRight size={14} />
              </a>
            </section>
          )}
          {c.listing_status === "managed" && !session.companies.some(member => member.id === c.id) && (
            <div className="provider-claim-note">
              <h3>Work at {c.name}?</h3>
              <p>Request access to join your company’s team.</p>
              <Link to={"/join-company?company=" + c.id}>
                Join this company <ArrowRight size={16} />
              </Link>
            </div>
          )}
          {c.listing_status === "unclaimed" && (
            <div className="provider-claim-note">
              <h3>Make this profile yours.</h3>
              <p>
                Manage company details, share your work and receive invitations.
              </p>
              <Link to={"/claim/" + (c.username || c.slug)}>
                Claim company profile
                <ArrowRight size={16} />
              </Link>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

function ProviderProject({
  project,
  demo,
}: {
  project: Project;
  demo: boolean;
}) {
  return (
    <section className="manage-dialog provider-project-dialog">
      {project.image_url && <img src={project.image_url} alt={project.name} />}
      <div>
        <span className="editorial-label">
          {demo ? "ILLUSTRATIVE DEMO PROJECT" : "COMPANY PROJECT"}
        </span>
        <h2>{project.name}</h2>
        <p className="provider-project-location">
          {[project.location, project.size, project.completed_year]
            .filter(Boolean)
            .join(" · ")}
        </p>
        <p>{project.description}</p>
        {project.url && (
          <a
            className="jobs-button jobs-secondary"
            href={project.url}
            target="_blank"
            rel="noreferrer"
          >
            Project website <ArrowUpRight size={16} />
          </a>
        )}
      </div>
    </section>
  );
}
