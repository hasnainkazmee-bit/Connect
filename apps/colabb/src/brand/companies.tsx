import { ReferralBadge } from "../referral-badge";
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
import { CertificationBadge, isCompanyCertification, isNabcepPersonnel, NabcepPersonnelBadge } from "../certification-badge";
import { isReplusEvent, ReplusBadge } from "../company-events";
import type { Company, Credential as CompanyCredential } from "../types";
import { BrandIcon as Icon } from "./icons";
import "./companies-reference.css";
import "./company-cards.css";
import "./social-company-workspace.css";
import "./companies-wide.css";

type Credential = {
  value: string;
  label: string;
  organization: string;
  scope: string;
  count: number;
};
type Provider = Company & {
  certifications?: (Pick<CompanyCredential, "id" | "title" | "category" | "scope" | "evidence_basis"> & {
    valid_until?: string | null;
  })[];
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
    q.trim() ? n.set("q", q.trim()) : n.delete("q");
    area.trim() ? n.set("location", area.trim()) : n.delete("location");
    v ? n.set(k, v) : n.delete(k);
    if (k !== "page") n.delete("page");
    if (k === "kind") { n.delete("trade"); n.delete("product"); }
    navigate("/providers" + (n.size ? "?" + n.toString() : ""), {
      flushSync: true,
    });
  }
  function applySearch() {
    const n = new URLSearchParams(params);
    for (const [k, v] of [
      ["q", q.trim()],
      ["location", area.trim()],
    ])
      v ? n.set(k, v) : n.delete(k);
    n.delete("page");
    navigate("/providers" + (n.size ? "?" + n.toString() : ""));
  }
  function search(e: FormEvent) {
    e.preventDefault();
    applySearch();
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
          <h1>Find solar industry companies</h1>
          <p>
            Explore companies, products, and services across the solar industry.
          </p>
        </div>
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
            placeholder="Search companies, services, or locations"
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
      <div className="company-directory-filter-row" aria-label="Filter companies">
        <label className="company-directory-select">
          <span className="cd-sr-only">Company type</span>
          <select
            value={params.get("kind") || ""}
            onChange={(e) => filter("kind", e.target.value)}
          >
            <option value="">All company types</option>
            {companyTypes.map(({ value, label }) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>
        <label className="company-directory-select">
          <span className="cd-sr-only">{params.get("kind") === "Manufacturer" ? "Product category" : "Service"}</span>
          {params.get("kind") === "Manufacturer" ? <select value={params.get("product") || ""} onChange={e => filter("product", e.target.value)}>
            <option value="">All products</option><option value="solar-modules">Solar panels</option><option value="inverters">Inverters</option><option value="battery-storage">Batteries & storage</option>
          </select> : <select value={params.get("trade") || ""} onChange={e => filter("trade", e.target.value)}>
            {(params.get("kind") === "Developer" ? [["", "All capabilities"],["Development","Project development"],["Engineering","Engineering"],["Procurement","Procurement"],["Construction","Construction"],["O&M","Operations & maintenance"]] : services).map(([value,label]) => <option key={value} value={value}>{label}</option>)}
          </select>}
        </label>
        <label className="company-directory-area">
          <Icon name="location" size={18} />
          <span className="cd-sr-only">Service area</span>
          <input
            type="search"
            maxLength={160}
            value={area}
            onChange={(e) => setArea(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                applySearch();
              }
            }}
            placeholder="Service area"
          />
          {area !== (params.get("location") || "") && (
            <button type="button" onClick={applySearch}>Apply</button>
          )}
        </label>
        <button
          type="button"
          className="company-directory-credential-toggle"
          aria-expanded={expanded}
          aria-controls="company-filters"
          onClick={() => setExpanded(!expanded)}
        >
          Credentials{selectedCredentials.length ? ` (${selectedCredentials.length})` : ""}
          <Icon name="chevron-down" size={16} />
        </button>
      </div>
      <div className="company-participation-row">
        <div role="group" aria-label="Company participation">
          {[["","All companies"],["managed","On Colabb"],["unclaimed","Directory listings"]].map(([value,label]) => <button key={value} type="button" aria-pressed={(params.get("participation") || "") === value} onClick={()=>filter("participation", value)}>{label}</button>)}
        </div>
        <p>Companies on Colabb can receive messages and job invitations. Directory listings include public contact details.</p>
      </div>
      <div className="company-results-toolbar">
        <h2 aria-live="polite">
          {loading
            ? "Finding companies…"
            : `${(result?.total || 0).toLocaleString()} companies`}
        </h2>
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
          <fieldset>
            <legend>Filter by credential</legend>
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

function companyOverview(description?: string) {
  const paragraphs = (description || "")
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.replace(/\s+/g, " ").trim())
    .filter((paragraph) => paragraph.length > 45);
  const first = paragraphs[0];
  const overview = first && /traces its roots|our history|where it started/i.test(first)
    ? paragraphs.find((paragraph) => /supply.chain/i.test(paragraph) && /offering|providing|connect/i.test(paragraph)) || first
    : first;
  if (!overview) return "";
  if (overview.length <= 260) return overview;
  const firstSentence = overview.match(/^[\s\S]*?[.!?](?=\s|$)/)?.[0];
  if (firstSentence && firstSentence.length >= 65 && firstSentence.length <= 260) return firstSentence;
  return overview.slice(0, 260).replace(/\s+\S*$/, "") + "…";
}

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
  const offerings = distinct(c.services?.length ? c.services : c.trades);
  const areas = distinct(c.service_areas);
  const overview = companyOverview(c.description);
  const capability = c.tagline?.trim() || overview;
  const featuredNabcep = c.certifications?.find(isNabcepPersonnel);
  const featuredCertification = c.certifications?.find(isCompanyCertification);
  const featuredCredential = featuredNabcep || featuredCertification || c.certifications?.[0];
  return (
    <article className="cd-company company-directory-card company-wide-card">
      <div className="company-wide-identity">
        <div className="company-card-identity">
          <Link className="cd-company-logo" to={href} aria-label={c.name + " profile"}>
            <Logo company={c} />
          </Link>
          <div>
            <h2><Link to={href}>{c.name}</Link><ReferralBadge tier={c.referral_tier} compact/></h2>
            {c.location && <p><Icon name="location" size={15} />{c.location}</p>}
          </div>
        </div>
        <div className="company-card-membership">
          <span
            className={"cd-identity" + (c.on_colabb ? " cd-managed" : "")}
            title={c.on_colabb
              ? "A managed company account. Review qualifications separately."
              : "Public company information. This company has not joined Colabb."}
          >
            {c.on_colabb && <OnColabbMark size={16} />}
            {c.on_colabb ? "On Colabb" : "Public listing"}
          </span>
        </div>
        {c.type && <span className="company-wide-type">{c.type}</span>}
      </div>
      <div className="company-wide-capability">
        <h3>{capability || c.name + " in the solar industry."}</h3>
        {overview && overview !== capability && <p className="company-wide-overview">{overview}</p>}
        {!!offerings.length && (
          <div className="company-services-inline">
            {offerings.slice(0, 3).map((service) => <span key={service}>{service}</span>)}
            {offerings.length > 3 && <Link to={href + "#services"}>+{offerings.length - 3} more</Link>}
          </div>
        )}
        {(Number(c.completed_jobs) > 0 || Number(c.project_count) > 0) && (
          <p className="company-wide-record">
            {Number(c.completed_jobs) > 0 && c.completed_jobs + " jobs completed"}
            {Number(c.completed_jobs) > 0 && Number(c.project_count) > 0 && " · "}
            {Number(c.project_count) > 0 && c.project_count + " project examples"}
          </p>
        )}
      </div>
      <div className="company-wide-details">
        {areas.length > 0 && (
          <div className="company-wide-fact">
            <span>Service area</span>
            <strong>{areas.slice(0, 2).join(" · ")}{areas.length > 2 ? " +" + (areas.length - 2) + " more" : ""}</strong>
          </div>
        )}
        {featuredCredential ? (
          <div className="company-wide-fact">
            <span>Credential</span>
            {featuredCredential && (isNabcepPersonnel(featuredCredential) || isCompanyCertification(featuredCredential)) ? (
              <Link className="company-wide-recognition" to={href + "#credentials"}>
                {isNabcepPersonnel(featuredCredential) ? <NabcepPersonnelBadge /> : <CertificationBadge />}
                <span>
                  <strong>{featuredCredential.title}</strong>
                  <small>{featuredCredential.scope === "personnel" ? "Personnel · " : ""}{featuredCredential.evidence_basis === "issuer" ? "Issuer source" : featuredCredential.evidence_basis === "company" ? "Company-reported" : "Directory source"}</small>
                </span>
              </Link>
            ) : (
              <Link to={href + "#credentials"}>{featuredCredential.title}</Link>
            )}
          </div>
        ) : null}
        {c.events?.length ? (
          <div className="company-wide-fact">
            <span>Event</span>
            {isReplusEvent(c.events[0]) ? (
              <Link className="company-wide-recognition" to={href + "#credentials"}>
                <ReplusBadge />
                <span>
                  <strong>RE+ 2026</strong>
                  <small>{c.events[0].participation[0].toUpperCase() + c.events[0].participation.slice(1)}</small>
                </span>
              </Link>
            ) : (
              <strong>{c.events[0].name} {c.events[0].year} · {c.events[0].participation[0].toUpperCase() + c.events[0].participation.slice(1)}</strong>
            )}
          </div>
        ) : null}
        <div className="company-card-actions">
          <Link className="cd-button cd-view-company" to={href}>
            View company <Icon name="arrow-right" size={18} />
          </Link>
          {c.id !== ownCompanyId && (
            <button className="company-wide-follow" aria-pressed={following}
              disabled={followDisabled} onClick={onFollow}>
              {following ? <Check size={15} /> : <Plus size={15} />}
              {following ? "Following" : "Follow"}
            </button>
          )}
        </div>
      </div>
    </article>
  );
}
