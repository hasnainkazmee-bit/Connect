import { useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  ArrowRight,
  BriefcaseBusiness,
  CheckCircle2,
  Clock3,
  MapPin,
  CalendarDays,
  Plus,
  Search,
  X,
} from "lucide-react";
import { Logo } from "./identity";
import type { Company } from "./types";
import "./brand/work-approved.css";
import type { JobFocusInput } from "./job-list-focus";
import { myJobSummary, type MyJobSummary } from "./my-jobs-model";

type ManagedJob = JobFocusInput & {
  id: string;
  title: string;
  location: string;
  work_arrangement?: string;
  company?: Company;
  start_window?: string;
  expected_duration?: string;
};
type Entry = { job: ManagedJob; summary: MyJobSummary };
const activities = [
  ["all", "All activity"],
  ["posted", "Hiring companies"],
  ["work", "Work I’m doing"],
  ["quotes", "Quotes you sent"],
  ["invitations", "Invitations"],
  ["drafts", "Drafts"],
] as const;
const views = [
  ["all", "All jobs"],
  ["attention", "Needs attention"],
  ["active", "In progress"],
  ["completed", "Finished"],
] as const;

function JobRow({ job, summary }: Entry) {
  const relationship = {
    hiring: "Posted by your company",
    providing: "Your company is doing this work",
    quoting: "Your proposal",
    invited: "You were invited to quote",
  }[summary.role];
  return (
    <li
      className={`aw-card aw-managed-job ${summary.attention ? "needs-attention" : ""}`}
    >
      <div className="aw-managed-main">
        <div className="aw-managed-kicker">
          <span className="aw-badge">{summary.label}</span>
          <span>{relationship}</span>
        </div>
        <h2>
          <Link to={`/jobs/${job.id}`}>{job.title || "Untitled draft"}</Link>
        </h2>
        <div className="aw-meta">
          {(job.location || job.work_arrangement === "remote") && (
            <span>
              <MapPin size={15} />
              {job.work_arrangement === "remote" ? "Remote" : job.location}
            </span>
          )}
          {job.start_window && (
            <span>
              <CalendarDays size={15} />
              {job.start_window}
            </span>
          )}
          {job.expected_duration && (
            <span>
              <Clock3 size={15} />
              {job.expected_duration}
            </span>
          )}
        </div>
        {job.company && (
          <div className="aw-company">
            <span className="aw-company-logo">
              <Logo company={job.company} />
            </span>
            <span>
              <strong>{job.company.name}</strong>
              <small>
                {summary.role === "hiring"
                  ? "Hiring company"
                  : "Posted this job"}
              </small>
            </span>
          </div>
        )}
        {summary.role === "hiring" && job.status === "open" && (
          <p className="aw-managed-count">
            {job.quote_count
              ? `${job.quote_count} ${job.quote_count === 1 ? "quote" : "quotes"} received`
              : "Waiting for companies to send their quotes"}
          </p>
        )}
      </div>
      <div className="aw-managed-next">
        <span className="aw-eyebrow">
          {summary.attention ? "Your next step" : "Where things stand"}
        </span>
        <h3>{summary.attention ? summary.actionLabel : summary.label}</h3>
        <p>{summary.detail}</p>
        <Link
          className={`aw-button ${summary.attention ? "aw-primary" : ""}`}
          to={`/jobs/${job.id}${summary.actionSuffix}`}
        >
          {summary.actionLabel}
          <ArrowRight size={17} />
        </Link>
        {summary.role === "hiring" && job.status === "open" && (
          <Link className="aw-text-link" to={`/jobs/${job.id}/matches`}>
            Manage invitations <ArrowRight size={14} />
          </Link>
        )}
      </div>
    </li>
  );
}

export function MyJobsWorkspace({
  jobs,
  companyId,
  canManage,
  loading,
  error,
  onRetry,
}: {
  jobs: ManagedJob[];
  companyId: string;
  canManage: boolean;
  loading: boolean;
  error: string;
  onRetry: () => void;
}) {
  const [params, setParams] = useSearchParams();
  const requestedView = params.get("view") || "all";
  // Existing links from Jobs and notifications keep their original meaning.
  const legacyActivity = activities.some(
    ([key]) => key !== "all" && key === requestedView,
  )
    ? requestedView
    : "all";
  const activity = activities.some(([key]) => key === params.get("activity"))
    ? params.get("activity")!
    : legacyActivity;
  const view = views.some(([key]) => key === requestedView)
    ? requestedView
    : "all";
  const query = params.get("q") || "";
  const entries = useMemo(
    () =>
      jobs.map((job) => ({
        job,
        summary: myJobSummary(job, companyId, canManage),
      })),
    [jobs, companyId, canManage],
  );
  const scoped = entries.filter(({ job, summary }) => {
    if (activity === "posted") return job.hiring_company_id === companyId;
    if (activity === "work") return job.hiring_company_id !== companyId;
    if (activity === "quotes") return !!job.my_quote_status;
    if (activity === "invitations")
      return !!job.invited && job.status === "open" && !job.my_quote_status;
    if (activity === "drafts") return summary.stage === "drafts";
    return true;
  });
  const matchesView = ({ summary }: Entry, key: string) =>
    key === "attention"
      ? summary.attention
      : key === "active"
        ? summary.stage === "active"
        : key === "completed"
          ? summary.stage === "finished"
          : true;
  const search = query.trim().toLocaleLowerCase();
  const matching = scoped.filter(
    (entry) =>
      !search ||
      [entry.job.title, entry.job.location, entry.job.company?.name].some(
        (value) => value?.toLocaleLowerCase().includes(search),
      ),
  );
  const visible = matching.filter((entry) => matchesView(entry, view));
  const attention = visible
    .filter(({ summary }) => summary.attention)
    .sort((a, b) => a.summary.priority - b.summary.priority);
  const remaining = visible.filter(({ summary }) => !summary.attention);
  const attentionCount = entries.filter(
    ({ summary }) => summary.attention,
  ).length;
  function filterParams(next: {
    view?: string;
    activity?: string;
    q?: string;
  }) {
    const p = new URLSearchParams();
    const values = { view, activity, q: query, ...next };
    if (values.view !== "all") p.set("view", values.view);
    if (values.activity !== "all") p.set("activity", values.activity);
    if (values.q) p.set("q", values.q);
    return p;
  }
  const filtered = view !== "all" || activity !== "all" || !!query;
  return (
    <div className="approved-work aw-my-jobs">
      <header className="aw-heading">
        <div>
          <h1>My jobs</h1>
          <p>The work you’re moving forward, and what needs you next.</p>
        </div>
        {canManage && (
          <Link className="aw-button aw-primary" to="/jobs/new">
            <Plus size={18} />
            Post a job
          </Link>
        )}
      </header>
      <nav className="aw-tabs aw-role-tabs" aria-label="Your role in the work">
        {[
          ["all", "All jobs"],
          ["posted", "Hiring companies"],
          ["work", "Work I’m doing"],
          ["drafts", "Drafts"],
        ].map(([key, label]) => (
          <Link
            key={key}
            to={{
              pathname: "/jobs/mine",
              search: filterParams({ activity: key, view: "all" }).toString(),
            }}
            aria-current={activity === key ? "page" : undefined}
          >
            {label}
            {key === "drafts" && (
              <span>
                {loading
                  ? "–"
                  : entries.filter((e) => e.summary.stage === "drafts").length}
              </span>
            )}
          </Link>
        ))}
      </nav>
      <div className="aw-overview-strip" aria-label="Job overview">
        <button
          onClick={() =>
            setParams(filterParams({ activity: "all", view: "attention" }))
          }
        >
          <strong>{loading ? "–" : attentionCount}</strong>
          <span>Needs your attention</span>
        </button>
        <button
          onClick={() =>
            setParams(filterParams({ activity: "all", view: "active" }))
          }
        >
          <strong>
            {loading
              ? "–"
              : entries.filter((e) => e.summary.stage === "active").length}
          </strong>
          <span>Jobs in progress</span>
        </button>
        <button
          onClick={() =>
            setParams(filterParams({ activity: "posted", view: "all" }))
          }
        >
          <strong>
            {loading
              ? "–"
              : jobs
                  .filter(
                    (j) =>
                      j.hiring_company_id === companyId && j.status === "open",
                  )
                  .reduce((n, j) => n + (j.quote_count || 0), 0)}
          </strong>
          <span>Quotes received</span>
        </button>
      </div>
      <div className="aw-managed-toolbar">
        <label className="aw-search-box">
          <Search size={18} />
          <input
            type="search"
            aria-label="Search your jobs"
            placeholder="Search jobs or companies"
            value={query}
            onChange={(event) =>
              setParams(filterParams({ q: event.target.value }), {
                replace: true,
              })
            }
          />
          {query && (
            <button
              className="aw-icon-button"
              aria-label="Clear search"
              onClick={() =>
                setParams(filterParams({ q: "" }), { replace: true })
              }
            >
              <X size={16} />
            </button>
          )}
        </label>
        <select
          aria-label="Filter by job status"
          value={view}
          onChange={(e) => setParams(filterParams({ view: e.target.value }))}
        >
          {views.map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by your activity"
          value={activity}
          onChange={(e) =>
            setParams(filterParams({ activity: e.target.value }))
          }
        >
          {activities.map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <section
        className="aw-managed-results"
        aria-label="Manage your jobs"
        aria-busy={loading}
      >
        {loading ? (
          <div className="aw-card aw-empty" role="status">
            <Clock3 size={28} />
            <h2>Loading your jobs…</h2>
          </div>
        ) : error ? (
          <div className="aw-card aw-empty">
            <p role="alert">{error}</p>
            <button className="aw-button" onClick={onRetry}>
              Try again
            </button>
          </div>
        ) : visible.length ? (
          <>
            {!!attention.length && (
              <section aria-labelledby="my-jobs-attention-heading">
                <h2 className="aw-group-title" id="my-jobs-attention-heading">
                  <span className="aw-attention-dot" />
                  Needs your attention <span>{attention.length}</span>
                </h2>
                <ul className="aw-managed-list">
                  {attention.map((entry) => (
                    <JobRow key={entry.job.id} {...entry} />
                  ))}
                </ul>
              </section>
            )}
            {!!remaining.length && (
              <section aria-labelledby="my-jobs-other-heading">
                <h2 className="aw-group-title" id="my-jobs-other-heading">
                  {attention.length
                    ? "Other jobs"
                    : view === "active"
                      ? "Work in progress"
                      : view === "completed"
                        ? "Finished jobs"
                        : activity === "drafts"
                          ? "Your drafts"
                          : "Your jobs"}
                  <span>{remaining.length}</span>
                </h2>
                <ul className="aw-managed-list">
                  {remaining.map((entry) => (
                    <JobRow key={entry.job.id} {...entry} />
                  ))}
                </ul>
              </section>
            )}
          </>
        ) : (
          <div className="aw-card aw-empty">
            {view === "attention" && !search ? (
              <CheckCircle2 size={30} />
            ) : (
              <BriefcaseBusiness size={30} />
            )}
            <h2>
              {search
                ? "No jobs match your search"
                : view === "attention"
                  ? "No actions waiting on you"
                  : filtered
                    ? "No jobs here yet"
                    : "Your next job starts here"}
            </h2>
            <p>
              {search
                ? "Try a job title, company name or location."
                : view === "attention"
                  ? "When a job needs a decision from you, you’ll find it here."
                  : activity === "quotes" || activity === "work"
                    ? "Quotes, invitations and work for your company will appear here."
                    : activity === "invitations"
                      ? "Invitations to quote will appear here."
                      : activity === "drafts"
                        ? "Jobs you save for later will appear here."
                        : view === "active"
                          ? "Once a company is chosen, follow the work here."
                          : view === "completed"
                            ? "Completed jobs and closed quotes will appear here."
                            : "Post a job to find a company, or find work for your own team."}
            </p>
            <div className="aw-button-row">
              {filtered ? (
                <button className="aw-button" onClick={() => setParams({})}>
                  View all jobs
                </button>
              ) : (
                <>
                  {canManage && (
                    <Link className="aw-button aw-primary" to="/jobs/new">
                      Post a job <ArrowRight size={16} />
                    </Link>
                  )}
                  <Link className="aw-button" to="/jobs">
                    Find work <ArrowRight size={16} />
                  </Link>
                </>
              )}
            </div>
          </div>
        )}
      </section>
      {!loading && !error && visible.length > 0 && (
        <p className="aw-result-footnote" aria-live="polite">
          {visible.length} {visible.length === 1 ? "job" : "jobs"}
          {filtered ? " in this view" : " total"}
        </p>
      )}
    </div>
  );
}
