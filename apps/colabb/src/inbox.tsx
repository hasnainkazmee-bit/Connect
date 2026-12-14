import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  BriefcaseBusiness,
  Building2,
  MessageSquare,
  PencilLine,
  Search,
} from "lucide-react";
import { api } from "./api";
import { useApp } from "./context";
import { Logo } from "./identity";
import type { Company, Network } from "./types";
import "./brand/inbox-home.css";

type JobThread = {
  job_id: string;
  provider_id: string;
  title: string;
  status: string;
  company: Company;
  body: string | null;
  unread_count: number;
  updated_at: string;
};
type Row = {
  id: string;
  company: Company;
  kind: "job" | "company";
  label: string;
  preview: string;
  time: string;
  unread: number;
  request: boolean;
  url: string;
};
export function InboxHome() {
  const { company, session, signIn, revision, admin } = useApp();
  const [query, setQuery] = useState(""),
    [search, setSearch] = useState(""),
    [filter, setFilter] = useState("all"),
    [kind, setKind] = useState("all");
  const [jobs, setJobs] = useState<JobThread[]>([]),
    [network, setNetwork] = useState<Network | null>(null),
    [page, setPage] = useState(1),
    [more, setMore] = useState(false);
  const [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [retry, setRetry] = useState(0);
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(query.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [query]);
  useEffect(() => {
    setJobs([]);
    setNetwork(null);
    setPage(1);
  }, [company?.id]);
  useEffect(() => {
    if (!company) return;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    void Promise.allSettled([
      api<{ threads: JobThread[]; hasMore: boolean }>(
        `/jobs/inbox?${new URLSearchParams({ q: search, page: String(page), unread: String(filter === "unread") })}`,
        { signal: controller.signal },
      ),
      api<Network>(`/network?${new URLSearchParams({ q: search })}`, {
        signal: controller.signal,
      }),
    ]).then(([work, companies]) => {
      if (controller.signal.aborted) return;
      if (work.status === "fulfilled") {
        setJobs((old) =>
          page === 1
            ? work.value.threads
            : [
                ...old.filter(
                  (o) =>
                    !work.value.threads.some(
                      (n) =>
                        n.job_id === o.job_id &&
                        n.provider_id === o.provider_id,
                    ),
                ),
                ...work.value.threads,
              ],
        );
        setMore(work.value.hasMore);
      } else {
        if (page === 1) setJobs([]);
        setMore(false);
      }
      setNetwork(companies.status === "fulfilled" ? companies.value : null);
      if (work.status === "rejected" || companies.status === "rejected")
        setError(
          "Some conversations couldn’t load. Your other messages are still available.",
        );
      setLoading(false);
    });
    return () => controller.abort();
  }, [company?.id, search, page, filter, revision, retry]);
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") setRetry((v) => v + 1);
    };
    const timer = window.setInterval(refresh, 20000);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, []);
  if (!session.user)
    return (
      <section className="inbox-home">
        <div className="inbox-home-panel inbox-home-empty">
          <MessageSquare size={28} />
          <h1>Your conversations</h1>
          <p>Sign in to see messages and job discussions.</p>
          <button className="button primary" onClick={() => signIn("/inbox")}>
            Sign in
          </button>
        </div>
      </section>
    );
  if (!company)
    return (
      <section className="inbox-home">
        <div className="inbox-home-panel inbox-home-empty">
          <MessageSquare size={28} />
          <h1>Join your company’s conversations</h1>
          <p>Find your team to receive messages and discuss work.</p>
          <Link className="button primary" to="/join-company">
            Find or join your company <ArrowRight size={16} />
          </Link>
        </div>
      </section>
    );
  const rows: Row[] = [
    ...jobs.map((j) => ({
      id: `job-${j.job_id}-${j.provider_id}`,
      company: j.company,
      kind: "job" as const,
      label: j.title,
      preview: j.body || `Job ${j.status.replaceAll("_", " ")}`,
      time: j.updated_at,
      unread: j.unread_count,
      request: false,
      url: `/jobs/inbox?${new URLSearchParams({ job: j.job_id, provider: j.provider_id })}`,
    })),
    ...(network?.connections || []).map((c) => ({
      id: c.id,
      company: c.company,
      kind: "company" as const,
      label:
        c.status === "disconnected"
          ? "Disconnected conversation"
          : "Company conversation",
      preview: c.last_message || "Start a conversation",
      time: c.last_message_at || c.created_at,
      unread: c.unread,
      request: false,
      url: `/inbox/companies?company=${c.company.id}`,
    })),
    ...(network?.incoming || []).map((c) => ({
      id: c.id,
      company: c.company,
      kind: "company" as const,
      label: "Message request",
      preview: c.note || `${c.author_name} wants to connect`,
      time: c.created_at,
      unread: 1,
      request: true,
      url: `/inbox/companies?company=${c.company.id}`,
    })),
    ...(network?.sent || []).map((c) => ({
      id: c.id,
      company: c.company,
      kind: "company" as const,
      label: "Request sent",
      preview: c.note || "Waiting for a reply",
      time: c.created_at,
      unread: 0,
      request: false,
      url: `/inbox/companies?company=${c.company.id}`,
    })),
  ]
    .filter(
      (r) =>
        (kind === "all" || r.kind === kind) &&
        (filter !== "unread" || r.unread > 0) &&
        (filter !== "requests" || r.request),
    )
    .sort((a, b) => Date.parse(b.time) - Date.parse(a.time));
  return (
    <section className="inbox-home">
      <header>
        <div>
          <span className="inbox-eyebrow">{company.name}</span>
          <h1>Inbox</h1>
          <p>Company messages and job conversations, together.</p>
        </div>
        {admin && (
          <Link
            className="button"
            to="/inbox/companies?new=1"
            state={{ fromInbox: true }}
          >
            <PencilLine size={16} /> New conversation
          </Link>
        )}
      </header>
      <div className="inbox-home-panel">
        <label className="inbox-global-search">
          <Search size={19} />
          <input
            type="search"
            aria-label="Search all conversations"
            placeholder="Search conversations"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <div className="inbox-home-controls">
          <div role="group" aria-label="Conversation status">
            {[
              ["all", "All"],
              ["unread", "Unread"],
              ["requests", "Requests"],
            ].map(([value, label]) => (
              <button
                key={value}
                aria-pressed={filter === value}
                onClick={() => {
                  setFilter(value);
                  if (value === "requests") setKind("all");
                  setPage(1);
                }}
              >
                {label}
              </button>
            ))}
          </div>
          {filter !== "requests" && (
            <label>
              <span className="sr-only">Conversation type</span>
              <select value={kind} onChange={(e) => setKind(e.target.value)}>
                <option value="all">All conversations</option>
                <option value="job">Jobs</option>
                <option value="company">Companies</option>
              </select>
            </label>
          )}
        </div>
        {error && (
          <p className="inbox-home-error" role="alert">
            {error}{" "}
            <button onClick={() => setRetry((v) => v + 1)}>Try again</button>
          </p>
        )}
        <div className="inbox-unified-list" aria-busy={loading}>
          {rows.map((row) => (
            <Link
              key={row.id}
              to={row.url}
              className={`inbox-unified-row ${row.unread ? "unread" : ""}`}
            >
              <Logo company={row.company} />
              <div>
                <div className="inbox-row-title">
                  <strong>{row.company.name}</strong>
                  <time dateTime={row.time}>
                    {new Date(row.time).toLocaleDateString(undefined, {
                      month: "short",
                      day: "numeric",
                    })}
                  </time>
                </div>
                <span className="inbox-row-context">
                  {row.kind === "job" ? (
                    <BriefcaseBusiness size={13} />
                  ) : (
                    <Building2 size={13} />
                  )}{" "}
                  {row.label}
                </span>
                <p>{row.preview}</p>
              </div>
              {row.unread > 0 && (
                <span
                  className="inbox-home-count"
                  aria-label={`${row.unread} unread`}
                >
                  {Math.min(row.unread, 99)}
                </span>
              )}
              <ArrowRight size={16} />
            </Link>
          ))}
          {!rows.length && !error && (
            <div className="inbox-home-empty" role="status">
              <MessageSquare size={28} />
              <h2>
                {loading
                  ? "Loading conversations…"
                  : search
                    ? "No matching conversations"
                    : filter === "unread"
                      ? "You’re all caught up"
                      : filter === "requests"
                        ? "No message requests"
                        : kind === "job"
                          ? "No job conversations yet"
                          : kind === "company"
                            ? "No company messages yet"
                            : "Your conversations start here"}
              </h2>
              {!loading && (
                <p>
                  {search
                    ? "Try a company name, job title or phrase."
                    : filter === "requests"
                      ? "New requests from other companies will appear here."
                      : filter === "unread"
                        ? "You have no unread messages."
                        : "Company messages and job discussions will appear here."}
                </p>
              )}
              {!loading && (search || filter !== "all" || kind !== "all") && (
                <button
                  className="button"
                  onClick={() => {
                    setQuery("");
                    setSearch("");
                    setFilter("all");
                    setKind("all");
                    setPage(1);
                  }}
                >
                  Show all conversations
                </button>
              )}
            </div>
          )}
        </div>
        {more && kind !== "company" && filter !== "requests" && (
          <button
            className="button inbox-more"
            disabled={loading}
            onClick={() => setPage((p) => p + 1)}
          >
            Load more conversations
          </button>
        )}
      </div>
    </section>
  );
}
