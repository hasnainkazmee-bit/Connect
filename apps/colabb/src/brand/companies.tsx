import { OnColabbMark } from "../on-colabb-mark";
import { flushSync } from "react-dom";
import { useEffect, useState, type FormEvent } from "react";
import {
  Link,
  useSearchParams,
  useParams,
  useNavigate,
} from "react-router-dom";
import { api } from "../api";
import { companyTypes } from "../../../api/src/shared/company-types";
import { useApp } from "../context";
import { useCompanyFollowing } from "../company-follow";
import { Check, Plus } from "lucide-react";
import { Logo } from "../identity";
import { CompanyEvents } from "../company-events";
import type { Company } from "../types";
import { BrandIcon as Icon } from "./icons";
import "./companies-reference.css";
import "./company-cards.css";
import "./social-company-workspace.css";

type Credential = {
  value: string;
  label: string;
  organization: string;
  scope: string;
  count: number;
};
type Provider = Company & {
  certifications?: { id: string; title: string; scope: string }[];
  certification_count?: number;
  trades: string[];
  availability: string;
  completed_jobs: number;
  project_count: number;
  on_colabb?: boolean;
  job_rating?: number;
  job_review_count?: number;
  project_types?: string[];
  latestProject?: {
    name: string;
    description: string;
    location: string;
    image_url?: string;
  } | null;
};
const services = [
  ["", "All services", "company"],
  ["Installation", "Installation", "solar-panel"],
  ["Electrical", "Electrical work", "electrical"],
  ["Crews", "Crews", "crew"],
  ["Equipment", "Equipment", "equipment"],
  ["Service", "Maintenance", "tools"],
  ["Design", "Design", "document"],
  ["Inspection", "Inspection", "checklist"],
  ["Roofing", "Roofing", "work"],
  ["Permitting", "Permitting", "document"],
  ["Logistics", "Logistics", "equipment"],
];
export function ColabbCompanies() {
  const { company } = useApp();
  const follows = useCompanyFollowing();
  const { page: routePage } = useParams();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [q, setQ] = useState(params.get("q") || "");
  const [area, setArea] = useState(params.get("location") || "");
  const [expanded, setExpanded] = useState(false);
  const [result, setResult] = useState<{
      providers: Provider[];
      total: number;
      page: number;
    } | null>(null),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true),
    [retry, setRetry] = useState(0);
  const [credentials, setCredentials] = useState<Credential[]>([]);
  const credentialQuery = params.get("credentials") || "";
  const [selectedCredentials, setSelectedCredentials] = useState(() =>
    credentialQuery.split(",").filter(Boolean),
  );
  useEffect(() => {
    setSelectedCredentials(credentialQuery.split(",").filter(Boolean));
  }, [credentialQuery]);
  const sample = params.has("sample")
    ? params.get("sample") === "true"
    : !!company?.is_demo;
  useEffect(() => {
    const c = new AbortController();
    api<{ directoryCredentials: Credential[] }>(
      "/jobs/provider-taxonomy?sample=" + sample,
      { signal: c.signal },
    )
      .then((v) => setCredentials(v.directoryCredentials || []))
      .catch(() => {});
    return () => c.abort();
  }, [sample]);
  useEffect(() => {
    setQ(params.get("q") || "");
    setArea(params.get("location") || "");
  }, [params]);
  useEffect(() => {
    const c = new AbortController();
    const query = new URLSearchParams(params);
    query.set("sample", String(sample));
    if (routePage) query.set("page", routePage);
    setLoading(true);
    setError("");
    api<{ providers: Provider[]; total: number; page: number }>(
      "/jobs/providers?" + query,
      { signal: c.signal },
    )
      .then(setResult)
      .catch((e) => {
        if (!c.signal.aborted) setError(e.message);
      })
      .finally(() => {
        if (!c.signal.aborted) setLoading(false);
      });
    return () => c.abort();
  }, [params, sample, retry, routePage]);
  function filter(k: string, v: string) {
    const n = new URLSearchParams(params);
    v ? n.set(k, v) : n.delete(k);
    if (k !== "page") n.delete("page");
    navigate("/providers" + (n.size ? "?" + n.toString() : ""), {
      flushSync: true,
    });
  }
  function search(e: FormEvent) {
    e.preventDefault();
    const n = new URLSearchParams(params);
    for (const [k, v] of [
      ["q", q.trim()],
      ["location", area.trim()],
    ])
      v ? n.set(k, v) : n.delete(k);
    n.delete("page");
    navigate("/providers" + (n.size ? "?" + n.toString() : ""));
  }
  const unfiltered =
    !sample && ![...params.keys()].some((k) => !["page", "sample"].includes(k));
  const hasFilters = [...params.keys()].some(
    (key) => !["page", "sample"].includes(key),
  );
  return (
    <div className="pd-page cd-page social-directory">
      <header className="cd-heading">
        <div>
          <h1>Find a company</h1>
          <p>
            Find the expertise you need. Follow the companies you want to know.
          </p>
        </div>
        <Link className="cd-button" to="/jobs/new">
          <Icon name="post-job" size={17} />
          Post a job
        </Link>
      </header>
      <form className="cd-search-form" onSubmit={search} role="search">
        <label className="cd-search-field">
          <Icon name="search" size={20} />
          <span className="cd-sr-only">Company or service</span>
          <input
            type="search"
            maxLength={160}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Company, service or expertise"
          />
        </label>
        <label className="cd-search-field cd-location-search">
          <Icon name="location" size={20} />
          <span className="cd-sr-only">City, state or service area</span>
          <input
            type="search"
            maxLength={160}
            value={area}
            onChange={(e) => setArea(e.target.value)}
            placeholder="City or state"
          />
        </label>
        <button
          className="cd-button cd-primary"
          type="submit"
          aria-label="Search companies"
        >
          Search
          <Icon name="arrow-right" size={17} />
        </button>
      </form>
      <div className="company-results-toolbar">
        <h2 aria-live="polite">
          {loading
            ? "Finding companies…"
            : `${(result?.total || 0).toLocaleString()} companies`}
        </h2>
        <div className="company-filter-controls">
          <select
            aria-label="Filter by service"
            value={params.get("trade") || ""}
            onChange={(e) => filter("trade", e.target.value)}
          >
            {services.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <select
            aria-label="Company profile"
            value={params.get("participation") || ""}
            onChange={(e) => filter("participation", e.target.value)}
          >
            <option value="">All companies</option>
            <option value="managed">On Colabb</option>
            <option value="unclaimed">Public listings</option>
          </select>
          <button
            className="cd-button cd-more-filters"
            aria-expanded={expanded}
            aria-controls="company-filters"
            onClick={() => setExpanded(!expanded)}
          >
            <Icon name="filters" size={16} />
            More filters
            {selectedCredentials.length > 0
              ? ` (${selectedCredentials.length})`
              : ""}
          </button>
        </div>
        <span
          className="company-sort-note"
          title="Companies on Colabb and complete company profiles are prioritised."
        >
          Most complete profiles first
        </span>
      </div>
      {expanded && (
        <section
          className="company-extra-filters"
          id="company-filters"
          aria-label="Company filters"
        >
          <label>
            Company type
            <select
              aria-label="Company type"
              value={params.get("kind") || ""}
              onChange={(e) => filter("kind", e.target.value)}
            >
              <option value="">All company types</option>
              {companyTypes.map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <fieldset>
            <legend>Certifications</legend>
            <p>
              Match any selected credential. Personnel and product
              qualifications are labelled separately.
            </p>
            <div className="company-certification-options">
              {credentials.length ? (
                credentials.map((c) => (
                  <label key={c.value}>
                    <input
                      type="checkbox"
                      checked={selectedCredentials.includes(c.value)}
                      onChange={(e) => {
                        const next = e.target.checked
                          ? [...selectedCredentials, c.value]
                          : selectedCredentials.filter(
                              (value) => value !== c.value,
                            );
                        // Commit the control before route data changes. A router
                        // transition must not briefly restore its previous check.
                        flushSync(() => setSelectedCredentials(next));
                        filter("credentials", next.join(","));
                      }}
                    />
                    <span>
                      {c.label}
                      {c.scope !== "company" && (
                        <small>
                          {c.scope === "personnel"
                            ? "Qualified personnel"
                            : "Product certification"}
                        </small>
                      )}
                    </span>
                    <small>{c.count}</small>
                  </label>
                ))
              ) : (
                <p>No certifications are available for these companies.</p>
              )}
            </div>
          </fieldset>
          <label className="sample-toggle">
            <input
              type="checkbox"
              checked={sample}
              onChange={(e) => filter("sample", String(e.target.checked))}
            />
            Show demo companies
          </label>
          <p className="company-filter-note">
            “On Colabb” means a managed company account. Review experience and
            qualifications separately.
          </p>
        </section>
      )}
      {hasFilters && (
        <div className="company-active-filters">
          <span>Showing companies that match your search.</span>
          <button
            className="pd-quiet"
            onClick={() =>
              navigate(sample ? "/providers?sample=true" : "/providers")
            }
          >
            Clear filters
          </button>
        </div>
      )}
      {sample && (
        <p className="company-active-filters">Demo companies for testing</p>
      )}
      <section className="cd-results" aria-label="Companies">
        {error ? (
          <div className="cd-empty">
            <h2>We couldn’t load companies.</h2>
            <p role="alert">{error}</p>
            <button
              className="cd-button"
              onClick={() => setRetry((v) => v + 1)}
            >
              Try again
            </button>
          </div>
        ) : loading ? (
          <div
            className="cd-company-list company-directory-grid"
            aria-busy="true"
          >
            {[1, 2, 3, 4].map((n) => (
              <article key={n} className="cd-company market-skeleton">
                <span />
                <span />
                <span />
              </article>
            ))}
          </div>
        ) : result?.providers.length ? (
          <div className="cd-company-list company-directory-grid">
            {result.providers.map((c) => (
              <CompanyCard
                key={c.id}
                company={c}
                ownCompanyId={company?.id}
                following={follows.following.includes(c.id)}
                followDisabled={!!follows.busy || follows.loading}
                onFollow={() => void follows.toggle(c.id)}
              />
            ))}
          </div>
        ) : (
          <div className="cd-empty">
            <Icon name="search" size={30} />
            <h2>No companies match yet.</h2>
            <p>Try a wider area or another service.</p>
            <button
              className="cd-button"
              onClick={() =>
                navigate(sample ? "/providers?sample=true" : "/providers")
              }
            >
              Clear filters
            </button>
          </div>
        )}
        {result && result.total > 24 && (
          <nav className="market-pagination" aria-label="Company pages">
            {unfiltered && result.page > 1 ? (
              <Link
                className="cd-button"
                rel="prev"
                to={
                  result.page === 2
                    ? "/providers"
                    : "/providers/page/" + (result.page - 1)
                }
              >
                Previous
              </Link>
            ) : (
              <button
                className="cd-button"
                disabled={result.page === 1}
                onClick={() => filter("page", String(result.page - 1))}
              >
                Previous
              </button>
            )}
            <span>
              Page {result.page} of {Math.ceil(result.total / 24)}
            </span>
            {unfiltered && result.page * 24 < result.total ? (
              <Link
                className="cd-button"
                rel="next"
                to={"/providers/page/" + (result.page + 1)}
              >
                Next
              </Link>
            ) : (
              <button
                className="cd-button"
                disabled={result.page * 24 >= result.total}
                onClick={() => filter("page", String(result.page + 1))}
              >
                Next
              </button>
            )}
          </nav>
        )}
      </section>
      <p className="company-directory-footnote">
        <Link to="/services">
          Browse companies by service and location
          <Icon name="arrow-right" size={15} />
        </Link>
      </p>
    </div>
  );
}

const profileUrl = (c: Company) =>
  "/" + encodeURIComponent(c.username || c.slug);
const distinct = (values: string[] = []) => [
  ...new Map(
    values
      .filter(Boolean)
      .map((value) => [value.trim().toLowerCase(), value.trim()]),
  ).values(),
];

function CompanyCard({
  company: c,
  ownCompanyId,
  following,
  followDisabled,
  onFollow,
}: {
  company: Provider;
  ownCompanyId?: string;
  following: boolean;
  followDisabled: boolean;
  onFollow: () => void;
}) {
  const href = profileUrl(c);
  const services = distinct(c.services?.length ? c.services : c.trades);
  const areas = distinct(c.service_areas);
  const [coverFailed, setCoverFailed] = useState(false);
  const cover =
    c.latestProject?.image_url ||
    (c.cover_url &&
    !["/assets/solar.jpg", "/assets/office.jpg"].includes(c.cover_url)
      ? c.cover_url
      : "");
  const description = c.description?.trim();
  const hasCover = !!cover && !coverFailed;
  const hasWorkRecord =
    Number(c.completed_jobs) > 0 ||
    Number(c.job_review_count) > 0 ||
    Number(c.project_count) > 0;
  useEffect(() => setCoverFailed(false), [cover]);
  return (
    <article
      className={`cd-company company-directory-card${hasCover ? "" : " company-card-without-cover"}`}
    >
      {hasCover && (
        <Link
          className="company-card-cover"
          to={href}
          aria-label={`${c.name} profile`}
        >
          <img
            src={cover}
            alt=""
            loading="lazy"
            decoding="async"
            onError={() => setCoverFailed(true)}
          />
          <span>
            {c.latestProject?.image_url
              ? `Recent work · ${c.latestProject.name}`
              : "Company overview"}
          </span>
        </Link>
      )}
      <div className="company-card-body">
        <div className="company-card-identity">
          <Link
            className="cd-company-logo"
            to={href}
            aria-label={`${c.name} profile`}
          >
            <Logo company={c} />
          </Link>
          <div>
            <h2>
              <Link to={href}>{c.name}</Link>
            </h2>
            {c.location && <p>{c.location}</p>}
          </div>
        </div>
        <div className="company-card-membership">
          <span
            className={`cd-identity${c.on_colabb ? " cd-managed" : ""}`}
            title={
              c.on_colabb
                ? "A managed company account. Review qualifications separately."
                : "Public company information. This company has not joined Colabb."
            }
          >
            {c.on_colabb && <OnColabbMark size={16} />}{" "}
            {c.on_colabb ? "On Colabb" : "Public listing"}
          </span>
          {c.type && <span>{c.type}</span>}
        </div>
        {c.tagline?.trim() && <h3>{c.tagline}</h3>}
        {description && description !== c.tagline?.trim() && (
          <p className="company-card-description">{description}</p>
        )}
        {!!services.length && (
          <div className="company-services-inline">
            {services.slice(0, 3).map((service) => (
              <span key={service}>{service}</span>
            ))}
            {services.length > 3 && (
              <Link to={href + "#services"}>+{services.length - 3} more</Link>
            )}
          </div>
        )}
        {hasWorkRecord ? (
          <div className="company-evidence">
            {Number(c.completed_jobs) > 0 && (
              <span>
                <strong>{c.completed_jobs}</strong>
                <small>Jobs completed</small>
              </span>
            )}
            {Number(c.job_review_count) > 0 && (
              <span>
                <strong>{Number(c.job_rating).toFixed(1)}</strong>
                <small>{c.job_review_count} job reviews</small>
              </span>
            )}
            {Number(c.project_count) > 0 && (
              <span>
                <strong>{c.project_count}</strong>
                <small>Project examples</small>
              </span>
            )}
          </div>
        ) : services.length > 0 || areas.length > 0 ? (
          <div className="company-evidence company-evidence-real">
            {services.length > 0 && (
              <Link to={href + "#services"}>
                <strong>{services.length}</strong>
                <small>Services & offerings</small>
              </Link>
            )}
            {areas.length > 0 && (
              <Link to={href + "#coverage"}>
                <Icon name="location" size={16} />
                <span>
                  {areas.slice(0, 2).join(" · ")}
                  {areas.length > 2 ? ` +${areas.length - 2} more` : ""}
                  <small>Service & supply area</small>
                </span>
              </Link>
            )}
          </div>
        ) : null}
        {hasWorkRecord && areas.length > 0 && (
          <p className="company-card-area">
            <Icon name="location" size={15} />
            Serves {areas.slice(0, 2).join(" · ")}
            {areas.length > 2 ? ` +${areas.length - 2} more` : ""}
          </p>
        )}
        {c.availability?.trim() && (
          <p className="company-card-area">
            <Icon name="availability" size={15} />
            {c.availability}
          </p>
        )}
        {(!!c.certifications?.length || !!c.events?.length) && (
          <div className="company-credential-badges">
            {c.certifications?.slice(0, 2).map((credential) => (
              <Link to={href + "#credentials"} key={credential.id}>
                <Icon name="credential" size={17} />
                <span>
                  {credential.title}
                  {credential.scope !== "company" && (
                    <small>
                      {credential.scope === "personnel"
                        ? "Personnel qualification"
                        : "Product certification"}
                    </small>
                  )}
                </span>
              </Link>
            ))}
            <CompanyEvents events={c.events} compact />
          </div>
        )}
        <div className="company-card-actions">
          <Link className="cd-button cd-view-company" to={href}>
            View company
            <Icon name="arrow-right" size={16} />
          </Link>
          {c.on_colabb && c.id !== ownCompanyId && (
            <button
              className="cd-button cd-follow-button"
              aria-pressed={following}
              disabled={followDisabled}
              onClick={onFollow}
            >
              {following ? <Check size={16} /> : <Plus size={16} />}{" "}
              {following ? "Following" : "Follow"}
            </button>
          )}
        </div>
      </div>
    </article>
  );
}
