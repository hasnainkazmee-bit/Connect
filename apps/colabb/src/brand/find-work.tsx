import { useEffect, useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { Link, useSearchParams } from "react-router-dom";
import {
  ArrowRight,
  Bookmark,
  BriefcaseBusiness,
  CalendarDays,
  ChevronDown,
  Clock3,
  MapPin,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { api } from "../api";
import { useApp } from "../context";
import { Logo } from "../identity";
import { OnColabbMark } from "../on-colabb-mark";
import type { Company } from "../types";
import "./work-approved.css";

const arrangements = [
  ["onsite", "On site"],
  ["remote", "Remote"],
  ["hybrid", "Hybrid"],
];
const trades = [
  ["installation", "Solar installation"],
  ["crew", "Installation crews"],
  ["electrical", "Electrical work"],
  ["roofing", "Roofing"],
  ["service", "Service & maintenance"],
  ["design", "Design & engineering"],
  ["permitting", "Permitting"],
  ["inspection", "Inspection & commissioning"],
  ["equipment", "Equipment sourcing"],
  ["logistics", "Logistics"],
  ["other", "Other solar work"],
];
type Job = {
  id: string;
  title: string;
  description: string;
  trade: string;
  location: string;
  start_window?: string;
  expected_duration?: string;
  work_arrangement?: string;
  quote_deadline?: string;
  budget_cents: number | null;
  company: Company;
  saved?: boolean;
  status: string;
  my_quote_status?: string;
  draftVersion?: number | null;
  draftUpdatedAt?: string;
  created_at: string;
};
const money = (n: number) =>
  new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(n / 100);
const date = (s?: string) =>
  s
    ? new Date(s).toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
        year: "numeric",
      })
    : "Not set";

export function FindWork() {
  const { session, company, revision, signIn, toast } = useApp();
  const [params, setParams] = useSearchParams();
  const collection = ["saved", "drafts"].includes(
    params.get("collection") || "",
  )
    ? params.get("collection")!
    : "all";
  const sample = params.has("sample")
    ? params.get("sample") === "true"
    : !!company?.is_demo;
  const [q, setQ] = useState(params.get("q") || ""),
    [location, setLocation] = useState(params.get("location") || "");
  const [jobs, setJobs] = useState<Job[]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [more, setMore] = useState(false),
    [retry, setRetry] = useState(0),
    [filters, setFilters] = useState(false),
    [saving, setSaving] = useState<string[]>([]);
  const page = Math.max(1, Number(params.get("page")) || 1);
  const trade = params.get("trade") || "";
  const [selectedTrade, setSelectedTrade] = useState(trade);
  const [showSamples, setShowSamples] = useState(sample);
  useEffect(() => setSelectedTrade(trade), [trade]);
  useEffect(() => setShowSamples(sample), [sample]);
  const filterButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    setQ(params.get("q") || "");
    setLocation(params.get("location") || "");
  }, [params]);
  useEffect(() => {
    const c = new AbortController();
    setLoading(true);
    setError("");
    setMore(false);
    if (collection !== "all" && !company) {
      setJobs([]);
      setLoading(false);
      return;
    }
    const query = new URLSearchParams(params);
    query.delete("collection");
    query.set("sample", String(sample));
    const path =
      collection === "saved"
        ? "/jobs/saved"
        : collection === "drafts"
          ? "/jobs/proposal-drafts"
          : "/jobs";
    api<{ jobs: Job[]; hasMore?: boolean }>(path + "?" + query, {
      signal: c.signal,
    })
      .then((v) => {
        setJobs(v.jobs);
        setMore(!!v.hasMore);
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(e.message);
      })
      .finally(() => {
        if (!c.signal.aborted) setLoading(false);
      });
    return () => c.abort();
  }, [params, collection, sample, company?.id, revision, retry]);
  function searchParams() {
    const next = new URLSearchParams(params);
    if (collection === "all") {
      for (const [key, value] of [
        ["q", q.trim()],
        ["location", location.trim()],
      ]) {
        value ? next.set(key, value) : next.delete(key);
      }
    }
    return next;
  }
  function change(key: string, value: string) {
    const next = searchParams();
    const edited =
      next.get("q") !== params.get("q") ||
      next.get("location") !== params.get("location");
    value ? next.set(key, value) : next.delete(key);
    if (key !== "page" || edited) next.delete("page");
    setParams(next);
  }
  function search(e: FormEvent) {
    e.preventDefault();
    const next = searchParams();
    next.delete("page");
    setFilters(false);
    setParams(next);
  }
  function clear() {
    setQ("");
    setLocation("");
    const next = new URLSearchParams();
    if (params.has("sample")) next.set("sample", String(sample));
    if (params.has("sort")) next.set("sort", params.get("sort")!);
    if (collection !== "all") next.set("collection", collection);
    setParams(next);
  }
  async function save(job: Job) {
    if (!session.user) {
      signIn();
      return;
    }
    if (!company) {
      toast("Join or create a company to save jobs.");
      return;
    }
    setSaving((s) => [...s, job.id]);
    try {
      const v = await api<{ saved: boolean }>(`/jobs/${job.id}/saved`, {
        method: "PUT",
        body: JSON.stringify({ saved: !job.saved }),
      });
      setJobs((rows) =>
        rows
          .map((j) => (j.id === job.id ? { ...j, saved: v.saved } : j))
          .filter((j) => collection !== "saved" || j.saved),
      );
      toast(v.saved ? "Job saved" : "Job removed from saved");
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setSaving((s) => s.filter((id) => id !== job.id));
    }
  }
  const hasFilters = ["q", "location", "trade", "arrangement", "start"].some(
    (key) => params.get(key),
  );
  return (
    <div className="approved-work aw-find-work">
      <header className="aw-heading">
        <div>
          <h1>Find work</h1>
          <p>Solar projects that fit the work you do.</p>
        </div>
        {company && (
          <span className="aw-browsing">
            Browsing as <strong>{company.name}</strong>
          </span>
        )}
      </header>
      <div className="aw-tabs-line">
        <nav className="aw-tabs" aria-label="Job collections">
          {[
            ["all", "Jobs"],
            ["saved", "Saved"],
            ["drafts", "Proposal drafts"],
          ].map(([key, label]) => (
            <button
              key={key}
              aria-current={collection === key ? "page" : undefined}
              onClick={() => {
                const next = new URLSearchParams();
                if (params.has("sample")) next.set("sample", String(sample));
                setFilters(false);
                if (key !== "all") next.set("collection", key);
                setParams(next);
              }}
            >
              {key === "saved" && <Bookmark size={16} />}
              {label}
            </button>
          ))}
        </nav>
        <Link to="/network/rfps" className="aw-text-link aw-rfp-link">
          Explore RFPs <ArrowRight size={16} />
        </Link>
      </div>
      {collection === "all" && (
        <form className="aw-search" onSubmit={search} role="search">
          <label>
            <Search size={21} />
            <input
              aria-label="Search jobs"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Job, skill or keyword"
              type="search"
            />
          </label>
          <label>
            <MapPin size={20} />
            <input
              aria-label="Search job location"
              type="search"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="City or state"
            />
          </label>
          <button className="aw-button aw-primary" type="submit">
            Search <ArrowRight size={17} />
          </button>
        </form>
      )}
      <div
        className={`aw-browse-grid ${collection !== "all" ? "aw-collection-grid" : ""}`}
      >
        <aside className={`aw-card aw-filters ${filters ? "is-open" : ""}`}>
          <button
            className="aw-mobile-filters"
            ref={filterButton}
            aria-controls="work-filters"
            aria-expanded={filters}
            onClick={() => setFilters((v) => !v)}
          >
            <SlidersHorizontal size={18} />
            Narrow your search
            <ChevronDown size={18} aria-hidden="true" />
          </button>
          <div className="aw-filter-body" id="work-filters">
            {collection === "all" ? (
              <>
                <h2>Narrow your search</h2>
                <fieldset className="aw-filter-group">
                  <legend>Work type</legend>
                  {[["", "All work"], ...trades].map(([key, label]) => (
                    <label className="aw-choice" key={key}>
                      <input
                        type="radio"
                        name="job-trade"
                        checked={selectedTrade === key}
                        onChange={() => {
                          // Check immediately, even while the router is transitioning.
                          flushSync(() => setSelectedTrade(key));
                          change("trade", key);
                        }}
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </fieldset>
                <div className="aw-filter-group">
                  <label className="aw-field">
                    Work location
                    <select
                      value={params.get("arrangement") || ""}
                      onChange={(e) => change("arrangement", e.target.value)}
                    >
                      <option value="">Any arrangement</option>
                      {arrangements.map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="aw-field">
                    Starts by
                    <input
                      type="date"
                      value={params.get("start") || ""}
                      onChange={(e) => change("start", e.target.value)}
                    />
                  </label>
                </div>
                {(hasFilters || q || location) && (
                  <button className="aw-text-link" onClick={clear}>
                    Clear filters <X size={15} />
                  </button>
                )}
                <label className="aw-choice aw-demo-choice">
                  <input
                    type="checkbox"
                    checked={showSamples}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      flushSync(() => setShowSamples(checked));
                      change("sample", String(checked));
                    }}
                  />
                  Show demo jobs
                </label>
                <button
                  className="aw-button aw-primary aw-show-results"
                  onClick={() => {
                    setFilters(false);
                    filterButton.current?.focus({ preventScroll: true });
                    filterButton.current?.scrollIntoView({ block: "center" });
                  }}
                >
                  Show results <ArrowRight size={16} />
                </button>
              </>
            ) : (
              <>
                <h2>
                  {collection === "saved"
                    ? "Your saved jobs"
                    : "Your proposals"}
                </h2>
                <p>
                  {collection === "saved"
                    ? "Keep promising jobs here while you decide what to take on."
                    : "Finish a proposal when you’re ready. Your draft stays private until you send it."}
                </p>
                <button
                  className="aw-text-link"
                  onClick={() => setParams({ sample: String(sample) })}
                >
                  Browse jobs <ArrowRight size={16} />
                </button>
              </>
            )}
            <div className="aw-filter-help">
              <p>
                Your company profile helps others understand the work you do.
              </p>
              {company ? (
                <Link className="aw-text-link" to="/settings/profile/services">
                  Edit services <ArrowRight size={15} />
                </Link>
              ) : session.user ? (
                <Link className="aw-text-link" to="/join-company">
                  Find or join your company <ArrowRight size={15} />
                </Link>
              ) : (
                <button className="aw-text-link" onClick={signIn}>
                  Sign in <ArrowRight size={15} />
                </button>
              )}
            </div>
          </div>
        </aside>
        <section
          className="aw-results"
          aria-label="Job results"
          aria-busy={loading}
        >
          <div className="aw-results-heading">
            <h2 aria-live="polite">
              {loading
                ? "Finding jobs…"
                : error
                  ? "Job results"
                  : `${jobs.length} ${collection === "saved" ? "saved " : ""}${jobs.length === 1 ? "job" : "jobs"}${more || page > 1 ? " on this page" : ""}`}
            </h2>
            {collection === "all" && (
              <select
                aria-label="Sort jobs"
                value={params.get("sort") || "newest"}
                onChange={(e) => change("sort", e.target.value)}
              >
                <option value="newest">Newest first</option>
                <option value="closing">Closing soonest</option>
                <option value="start">Earliest start</option>
                <option value="budget">Highest budget</option>
              </select>
            )}
          </div>
          {hasFilters && (
            <div className="aw-applied">
              <span>
                {[
                  params.get("q"),
                  params.get("location"),
                  trades.find(([key]) => key === trade)?.[1],
                  arrangements.find(
                    ([key]) => key === params.get("arrangement"),
                  )?.[1],
                  params.get("start") &&
                    "Starts by " + date(params.get("start") + "T00:00:00"),
                ]
                  .filter(Boolean)
                  .join(" · ") || "Filters applied"}
              </span>
              <button className="aw-text-link" onClick={clear}>
                Clear <X size={14} />
              </button>
            </div>
          )}
          {loading ? (
            <div className="aw-card aw-empty" role="status">
              <Search size={28} />
              <h2>Finding your next job…</h2>
            </div>
          ) : error ? (
            <div className="aw-card aw-empty">
              <h2>We couldn’t load these jobs.</h2>
              <p role="alert">{error}</p>
              <button
                className="aw-button"
                onClick={() => setRetry((v) => v + 1)}
              >
                Try again
              </button>
            </div>
          ) : jobs.length ? (
            <div className="aw-job-list">
              {jobs.map((job) => (
                <article className="aw-card aw-job-card" key={job.id}>
                  <div className="aw-job-kicker">
                    <span>
                      {trades.find(([key]) => key === job.trade)?.[1] ||
                        job.trade}
                    </span>
                    {job.draftVersion != null && (
                      <span className="aw-badge">Proposal draft</span>
                    )}
                    {job.company?.is_demo && (
                      <span className="aw-badge">Demo</span>
                    )}
                    <button
                      className="aw-icon-button aw-save"
                      onClick={() => void save(job)}
                      disabled={saving.includes(job.id)}
                      aria-label={`${job.saved ? "Unsave" : "Save"} ${job.title}`}
                      aria-pressed={!!job.saved}
                    >
                      <Bookmark
                        size={20}
                        fill={job.saved ? "currentColor" : "none"}
                      />
                    </button>
                  </div>
                  <h2 className="aw-job-title">
                    <Link to={`/jobs/${job.id}`}>{job.title}</Link>
                  </h2>
                  <div className="aw-meta">
                    <span>
                      <MapPin size={16} />
                      {job.work_arrangement === "remote"
                        ? "Remote"
                        : job.location || "Location to be agreed"}
                      {job.work_arrangement === "hybrid" && " · Hybrid"}
                    </span>
                    <span>
                      <CalendarDays size={16} />
                      {job.start_window || "Start to be agreed"}
                    </span>
                    {job.expected_duration && (
                      <span>
                        <Clock3 size={16} />
                        {job.expected_duration}
                      </span>
                    )}
                  </div>
                  <p className="aw-job-description">{job.description}</p>
                  {job.quote_deadline && (
                    <div className="aw-deadline">
                      <CalendarDays size={15} />
                      Proposals close {date(job.quote_deadline)}
                    </div>
                  )}
                  <footer className="aw-job-bottom">
                    <div className="aw-job-company-actions">
                      <Link
                        to={`/${job.company?.username || job.company?.slug}`}
                        className="aw-company"
                      >
                        <span className="aw-company-logo">
                          <Logo company={job.company} />
                        </span>
                        <span>
                          <strong>
                            {job.company?.name || "Hiring company"}
                          </strong>
                          <small>Posted {date(job.created_at)}</small>
                        </span>
                        {job.company?.listing_status === "managed" && (
                          <span className="aw-member" title="On Colabb">
                            <OnColabbMark size={16} />
                          </span>
                        )}
                      </Link>
                      <Link
                        className={`aw-button ${job.draftVersion != null ? "aw-primary" : ""}`}
                        to={`/jobs/${job.id}${job.draftVersion != null ? "?action=quote" : ""}`}
                      >
                        {job.draftVersion != null
                          ? "Continue proposal"
                          : "View job"}
                        <ArrowRight size={17} />
                      </Link>
                    </div>
                    <div className="aw-price">
                      <strong>
                        {job.budget_cents != null
                          ? money(job.budget_cents)
                          : "Open to quotes"}
                      </strong>
                      <span>
                        {job.budget_cents != null
                          ? "Total budget · USD"
                          : "Propose your price"}
                      </span>
                    </div>
                  </footer>
                </article>
              ))}
            </div>
          ) : (
            <div className="aw-card aw-empty">
              <BriefcaseBusiness size={30} />
              <h2>
                {collection === "saved"
                  ? "No saved jobs yet."
                  : collection === "drafts"
                    ? "No unfinished proposals."
                    : hasFilters
                      ? "No jobs match your filters."
                      : "No open jobs right now."}
              </h2>
              <p>
                {collection !== "all" && !company
                  ? session.user
                    ? "Join your company to save jobs and start proposals."
                    : "Sign in with your company to keep saved jobs and proposal drafts together."
                  : collection === "saved"
                    ? "Save a job while browsing to come back to it later."
                    : collection === "drafts"
                      ? "Start a proposal from a job, then save your draft to continue later."
                      : hasFilters
                        ? "Try a broader area or a different type of work."
                        : "Find companies in your area and follow their project updates."}
              </p>
              {collection !== "all" && !company ? (
                session.user ? (
                  <Link className="aw-button aw-primary" to="/join-company">
                    Find or join your company
                  </Link>
                ) : (
                  <button className="aw-button aw-primary" onClick={signIn}>
                    Sign in
                  </button>
                )
              ) : collection === "all" && !hasFilters ? (
                <Link className="aw-button" to="/providers">
                  Find companies <ArrowRight size={16} />
                </Link>
              ) : (
                <button
                  className="aw-button"
                  onClick={
                    hasFilters
                      ? clear
                      : () => setParams(sample ? { sample: "true" } : {})
                  }
                >
                  {hasFilters ? "Clear filters" : "Browse jobs"}
                </button>
              )}
            </div>
          )}
          {!loading && !error && (more || page > 1) && (
            <nav className="aw-pagination" aria-label="Job pages">
              <button
                className="aw-button"
                disabled={page === 1}
                onClick={() => change("page", String(page - 1))}
              >
                Previous
              </button>
              <span>Page {page}</span>
              <button
                className="aw-button"
                disabled={!more}
                onClick={() => change("page", String(page + 1))}
              >
                Next
              </button>
            </nav>
          )}
        </section>
      </div>
    </div>
  );
}
