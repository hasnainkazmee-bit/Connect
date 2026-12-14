import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  Bookmark,
  ClipboardList,
  MapPin,
  Plus,
  Search,
  Zap,
} from "lucide-react";
import { api } from "../api";
import { useApp } from "../context";
import type { RfpRecord } from "../../../api/src/shared/rfp";
import {
  Badge,
  Button,
  Card,
  CompanyIdentity,
  EmptyState,
  PageHeading,
  Tabs,
} from "./ui";
import { SCOPES, dateLabel } from "./fields";
import "./rfp.css";
import "./primitives.css";
export { RfpBuilder } from "./builder";
export { RfpDetail } from "./detail";
export const statusLabel = (rfp: RfpRecord) =>
  rfp.status === "draft"
    ? "Draft"
    : rfp.status === "selected"
      ? "Company selected"
      : rfp.status === "closed"
        ? "Closed"
        : rfp.deadline < new Date().toISOString().slice(0, 10)
          ? "Deadline passed"
          : "Open for proposals";
export function RfpDirectory() {
  const { company, admin, revision, session, signIn } = useApp();
  const [tab, setTab] = useState("browse"),
    [q, setQ] = useState(""),
    [search, setSearch] = useState(""),
    [scope, setScope] = useState(""),
    [rows, setRows] = useState<RfpRecord[]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [retry, setRetry] = useState(0),
    [busy, setBusy] = useState<string[]>([]),
    [page, setPage] = useState(1),
    [hasMore, setHasMore] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(q.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [q]);
  useEffect(() => {
    const c = new AbortController();
    const query = new URLSearchParams({ view: tab, page: String(page) });
    if (search) query.set("q", search);
    if (scope) query.set("scope", scope);
    setLoading(true);
    setError("");
    api<{ rfps: RfpRecord[]; hasMore?: boolean }>(`/rfps?${query}`, {
      signal: c.signal,
    })
      .then((v) => {
        if (c.signal.aborted) return;
        setRows(v.rfps);
        setHasMore(!!v.hasMore);
      })
      .catch((e) => {
        if (!c.signal.aborted) {
          setError(e.message);
          setRows([]);
          setHasMore(false);
        }
      })
      .finally(() => {
        if (!c.signal.aborted) setLoading(false);
      });
    return () => c.abort();
  }, [tab, page, search, scope, company?.id, revision, retry]);
  const searching = loading || q.trim() !== search;
  async function save(rfp: RfpRecord) {
    if (!session.user) {
      signIn(`/network/rfps/${rfp.id}`);
      return;
    }
    setBusy((v) => [...v, rfp.id]);
    try {
      await api(`/rfps/${rfp.id}/saved`, {
        method: "PUT",
        body: JSON.stringify({ saved: !rfp.saved }),
      });
      setRows((v) =>
        v
          .map((r) => (r.id === rfp.id ? { ...r, saved: !r.saved } : r))
          .filter((r) => tab !== "saved" || r.saved),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy((v) => v.filter((id) => id !== rfp.id));
    }
  }
  return (
    <div className="rfp-root rfp-directory">
      <PageHeading
        title="RFPs"
        description="Detailed projects. Thoughtful proposals."
        action={
          admin ? (
            <Button to="/network/rfps/new" variant="primary">
              <Plus size={17} />
              Post an RFP
            </Button>
          ) : !session.user ? (
            <Button
              variant="primary"
              onClick={() => signIn("/network/rfps/new")}
            >
              <Plus size={17} />
              Post an RFP
            </Button>
          ) : undefined
        }
      />
      <Tabs
        value={tab}
        onChange={(v) => {
          if (!session.user && v !== "browse") {
            signIn("/network/rfps");
            return;
          }
          setTab(v);
          setPage(1);
        }}
        items={[
          { id: "browse", label: "Explore RFPs" },
          { id: "mine", label: "Your RFPs" },
          { id: "invited", label: "Invitations" },
          { id: "saved", label: "Saved" },
        ]}
      />
      <div className="rfp-search-row">
        <label className="rfp-search">
          <Search size={18} />
          <input
            type="search"
            aria-label="Search RFPs"
            placeholder="Search projects or locations"
            maxLength={200}
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </label>
        <select
          aria-label="Filter by scope"
          value={scope}
          onChange={(e) => {
            setScope(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All scopes</option>
          {SCOPES.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </div>
      {error && (
        <div className="error" role="alert">
          {error}
          <Button onClick={() => setRetry((n) => n + 1)}>Try again</Button>
        </div>
      )}
      {searching ? (
        <div className="rfp-loading" role="status">
          Loading RFPs…
        </div>
      ) : (
        <>
          {rows.length > 0 && (
            <p className="rfp-result-count">
              {rows.length} {rows.length === 1 ? "RFP" : "RFPs"}
              {hasMore || page > 1 ? " on this page" : ""}
            </p>
          )}
          <div className="rfp-list">
            {rows.map((rfp) => (
              <Card className="rfp-opportunity" key={rfp.id}>
                <div className="rfp-opportunity-top">
                  <Badge>{statusLabel(rfp)}</Badge>
                  <button
                    className="icon-button"
                    disabled={busy.includes(rfp.id)}
                    aria-label={`${rfp.saved ? "Unsave" : "Save"} ${rfp.title}`}
                    aria-pressed={rfp.saved}
                    onClick={() => void save(rfp)}
                  >
                    <Bookmark
                      size={19}
                      fill={rfp.saved ? "currentColor" : "none"}
                    />
                  </button>
                </div>
                <Link
                  to={`/network/rfps/${rfp.id}${rfp.status === "draft" ? "/edit" : ""}`}
                  className="rfp-title-link"
                >
                  <h2>{rfp.title || "Untitled RFP"}</h2>
                </Link>
                <div className="rfp-meta">
                  <span>
                    <MapPin size={15} />
                    {rfp.site || "Site to be added"}
                  </span>
                  {rfp.systemSize && (
                    <span>
                      <Zap size={15} />
                      {rfp.systemSize} {rfp.systemUnit}
                    </span>
                  )}
                </div>
                <p className="rfp-card-description">{rfp.description}</p>
                <div className="rfp-scope-tags">
                  {rfp.scope.map((s) => (
                    <span key={s}>{s}</span>
                  ))}
                </div>
                <div className="rfp-opportunity-footer">
                  <CompanyIdentity
                    company={rfp.companyDetails}
                    detail="Project owner"
                  />
                  <div className="rfp-closing">
                    <small>Proposals close</small>
                    <strong>{dateLabel(rfp.deadline)}</strong>
                  </div>
                  <Button
                    to={`/network/rfps/${rfp.id}${rfp.status === "draft" ? "/edit" : ""}`}
                  >
                    {rfp.status === "draft" ? "Continue draft" : "View RFP"}
                    <ArrowRight size={17} />
                  </Button>
                </div>
              </Card>
            ))}
          </div>
          {!rows.length && !error && (
            <EmptyState
              title={
                search || scope
                  ? "No RFPs match your filters"
                  : tab === "mine"
                    ? "Your detailed projects start here"
                    : tab === "invited"
                      ? "No RFP invitations yet"
                      : tab === "saved"
                        ? "Keep the right RFPs close"
                        : "No RFPs to show yet"
              }
              description={
                search || scope
                  ? "Try a broader search or another scope."
                  : tab === "saved"
                    ? "Save RFPs as you browse to come back to them here."
                    : tab === "invited"
                      ? "Invitations to submit a proposal will appear here."
                      : "RFPs give companies a clear scope, submission requirements and a schedule for proposals."
              }
              action={
                search || scope ? (
                  <Button
                    onClick={() => {
                      setQ("");
                      setSearch("");
                      setScope("");
                      setPage(1);
                    }}
                  >
                    Clear filters
                  </Button>
                ) : tab === "invited" || tab === "saved" ? (
                  <Button
                    onClick={() => {
                      setTab("browse");
                      setPage(1);
                    }}
                  >
                    Explore RFPs
                  </Button>
                ) : admin ? (
                  <Button variant="primary" to="/network/rfps/new">
                    Post an RFP
                    <Plus size={17} />
                  </Button>
                ) : undefined
              }
            />
          )}
        </>
      )}
      {(page > 1 || hasMore) && (
        <nav className="rfp-pagination" aria-label="RFP pages">
          <Button
            disabled={page === 1 || searching}
            onClick={() => setPage((p) => p - 1)}
          >
            Previous
          </Button>
          <span>Page {page}</span>
          <Button
            disabled={!hasMore || searching}
            onClick={() => setPage((p) => p + 1)}
          >
            Next
          </Button>
        </nav>
      )}
      <div className="rfp-directory-note">
        <ClipboardList size={20} />
        <p>
          <strong>Have a straightforward piece of work?</strong>
          <br />
          Use a job for a clear scope and a simpler quote process.{" "}
          <Link to="/jobs/new">
            Post a job <ArrowRight size={13} />
          </Link>
        </p>
      </div>
    </div>
  );
}
