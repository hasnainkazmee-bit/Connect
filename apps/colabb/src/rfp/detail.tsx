import React, { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { Link, useParams, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  FileText,
  MapPin,
  MessageSquare,
  Send,
  Users,
  Zap,
} from "lucide-react";
import { api, post } from "../api";
import { useApp } from "../context";
import { usePageGuard } from "../page-navigation";
import type {
  RfpRecord,
  RfpProposal,
  RfpFile,
  RfpCompany,
} from "../../../api/src/shared/rfp";
import {
  Badge,
  Button,
  Card,
  CompanyIdentity,
  CompanyLogo,
  EmptyState,
  Field,
  Tabs,
} from "./ui";
import { Attachments, UploadFiles, useFileViewer } from "./files";
import { BriefSummary, REQUIREMENTS, dateLabel } from "./fields";
type Detail = {
  rfp: RfpRecord;
  proposals: RfpProposal[];
  invitations: { companyId: string; [key: string]: unknown }[];
};
const blank = {
  approach: "",
  team: "",
  schedule: "",
  commercial: "",
  files: [] as RfpFile[],
};
export function RfpDetail() {
  const { id } = useParams(),
    [params] = useSearchParams();
  const { company, admin, toast } = useApp();
  const [data, setData] = useState<Detail | null>(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [tab, setTab] = useState("brief"),
    [inviting, setInviting] = useState(params.get("invite") === "1"),
    [candidates, setCandidates] = useState<
      (RfpCompany & { invited: boolean })[]
    >([]),
    [candidateQuery, setCandidateQuery] = useState(""),
    [selected, setSelected] = useState<string[]>([]),
    [busy, setBusy] = useState(false),
    [uploading, setUploading] = useState(false),
    [proposal, setProposal] = useState(blank),
    [savedProposal, setSavedProposal] = useState(JSON.stringify(blank)),
    [ownVersion, setOwnVersion] = useState(0),
    [confirm, setConfirm] = useState<RfpProposal | null>(null),
    [closing, setClosing] = useState(false);
  const viewer = useFileViewer();
  const dirty = tab === "respond" && JSON.stringify(proposal) !== savedProposal;
  usePageGuard(dirty, busy || uploading);
  const [candidateLoading, setCandidateLoading] = useState(false),
    [candidateError, setCandidateError] = useState(""),
    [candidateRetry, setCandidateRetry] = useState(0);
  async function load() {
    const result = await api<Detail>(`/rfps/${id}`);
    setData(result);
    const own = result.proposals.find((p) => p.company === company?.id);
    if (own) {
      const fields = {
        approach: own.approach,
        team: own.team,
        schedule: own.schedule,
        commercial: own.commercial,
        files: own.files,
      };
      setProposal(fields);
      setSavedProposal(JSON.stringify(fields));
      setOwnVersion(own.version);
    }
    return result;
  }
  useEffect(() => {
    let live = true;
    setLoading(true);
    setError("");
    api<Detail>(`/rfps/${id}`)
      .then((result) => {
        if (!live) return;
        setData(result);
        const own = result.proposals.find((p) => p.company === company?.id);
        const fields = own
          ? {
              approach: own.approach,
              team: own.team,
              schedule: own.schedule,
              commercial: own.commercial,
              files: own.files,
            }
          : blank;
        setProposal(fields);
        setSavedProposal(JSON.stringify(fields));
        setOwnVersion(own?.version || 0);
      })
      .catch((e) => {
        if (live) setError(e.message);
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [id, company?.id]);
  useEffect(() => {
    setCandidates([]);
    setSelected([]);
    setCandidateQuery("");
  }, [id, company?.id]);
  useEffect(() => {
    if (!inviting || !data?.rfp.canManage) return;
    const controller = new AbortController();
    setCandidateLoading(true);
    setCandidateError("");
    const timer = window.setTimeout(
      () => {
        const query = new URLSearchParams({ q: candidateQuery.trim() });
        api<{ companies: (RfpCompany & { invited: boolean })[] }>(
          `/rfps/${id}/invitation-candidates?${query}`,
          { signal: controller.signal },
        )
          .then((v) => {
            if (!controller.signal.aborted) setCandidates(v.companies);
          })
          .catch((e) => {
            if (!controller.signal.aborted) {
              setCandidates([]);
              setCandidateError(e.message);
            }
          })
          .finally(() => {
            if (!controller.signal.aborted) setCandidateLoading(false);
          });
      },
      candidateQuery.trim() ? 300 : 0,
    );
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [
    inviting,
    id,
    data?.rfp.canManage,
    company?.id,
    candidateQuery,
    candidateRetry,
  ]);
  async function action(fn: () => Promise<void>) {
    if (busy || uploading) return;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function invite() {
    await action(async () => {
      await post(`/rfps/${id}/invitations`, { companyIds: selected });
      toast(
        `${selected.length} ${selected.length === 1 ? "company invited" : "companies invited"} to submit a proposal.`,
      );
      setSelected([]);
      setInviting(false);
      await load();
    });
  }
  async function saveProposal(submit: boolean) {
    await action(async () => {
      const saved = await api<{ proposal: RfpProposal }>(
        `/rfps/${id}/proposal`,
        {
          method: "PUT",
          body: JSON.stringify({
            expectedVersion: ownVersion,
            proposal: {
              approach: proposal.approach,
              team: proposal.team,
              schedule: proposal.schedule,
              commercial: proposal.commercial,
              fileIds: proposal.files.map((f) => f.id),
            },
          }),
        },
      );
      setOwnVersion(saved.proposal.version);
      flushSync(() => setSavedProposal(JSON.stringify(proposal)));
      if (submit) {
        await post(`/rfps/${id}/proposal/submit`, {
          expectedVersion: saved.proposal.version,
        });
        await load();
        setTab("brief");
        toast("Proposal submitted. The project owner can now review it.");
      } else
        toast("Proposal draft saved. Only your company can see this draft.");
    });
  }
  if (loading)
    return (
      <div className="rfp-root rfp-loading" role="status">
        Opening RFP…
      </div>
    );
  if (!data)
    return (
      <div className="rfp-root">
        <EmptyState
          title="This RFP is unavailable"
          description={error || "It may be private or no longer available."}
          action={<Button to="/network/rfps">Back to RFPs</Button>}
        />
      </div>
    );
  const rfp = data.rfp,
    owner = rfp.company === company?.id,
    closed =
      rfp.status !== "open" ||
      rfp.deadline < new Date().toISOString().slice(0, 10),
    own = data.proposals.find((p) => p.company === company?.id);
  const change = (key: keyof typeof blank, value: string | RfpFile[]) =>
    setProposal((p) => ({ ...p, [key]: value }));
  return (
    <div className="rfp-root rfp-detail">
      <div className="rfp-breadcrumb">
        <Link to="/network/rfps">
          <ArrowLeft size={15} />
          RFPs
        </Link>
        <span>/</span>
        <span>Project brief</span>
      </div>
      <div className="rfp-detail-heading">
        <Badge>
          {rfp.status === "selected"
            ? "Company selected"
            : rfp.status === "draft"
              ? "Draft"
              : closed
                ? "Proposals closed"
                : "Open for proposals"}
        </Badge>
        {rfp.visibility === "invite_only" && <Badge>Invitation only</Badge>}
        <h1>{rfp.title}</h1>
        <div className="rfp-meta">
          <span>
            <MapPin size={16} />
            {rfp.site}
          </span>
          <span>
            <Zap size={16} />
            {rfp.systemSize} {rfp.systemUnit}
          </span>
        </div>
        <div className="rfp-detail-company">
          <CompanyIdentity
            company={rfp.companyDetails}
            detail="Project owner"
          />
          <button
            className="icon-button"
            aria-label={rfp.saved ? "Unsave RFP" : "Save RFP"}
            aria-pressed={rfp.saved}
            disabled={busy}
            onClick={() =>
              void action(async () => {
                await api(`/rfps/${id}/saved`, {
                  method: "PUT",
                  body: JSON.stringify({ saved: !rfp.saved }),
                });
                setData({ ...data, rfp: { ...rfp, saved: !rfp.saved } });
              })
            }
          >
            <Bookmark size={19} fill={rfp.saved ? "currentColor" : "none"} />
          </button>
        </div>
      </div>
      <div className="rfp-detail-actions">
        {owner ? (
          <>
            {rfp.canManage && rfp.status === "draft" ? (
              <Button to={`/network/rfps/${id}/edit`} variant="primary">
                Continue draft
              </Button>
            ) : (
              rfp.canManage && (
                <Button
                  variant="primary"
                  disabled={closed}
                  onClick={() => setInviting((v) => !v)}
                >
                  <Users size={17} />
                  {inviting ? "Back to brief" : "Invite companies"}
                </Button>
              )
            )}
            <span className="muted">
              {rfp.invitationCount} invited · {rfp.proposalCount}{" "}
              {rfp.proposalCount === 1 ? "proposal" : "proposals"}
            </span>
            {rfp.canManage && rfp.status === "open" && (
              <Button
                disabled={busy}
                variant="quiet"
                onClick={() => {
                  setClosing(true);
                  setInviting(false);
                }}
              >
                Close RFP
              </Button>
            )}
          </>
        ) : rfp.canRespond ? (
          <>
            <Button variant="primary" onClick={() => setTab("respond")}>
              <FileText size={17} />
              {own?.submittedAt
                ? "Revise your proposal"
                : own
                  ? "Continue proposal"
                  : "Prepare a proposal"}
            </Button>
            <span className="muted">Due {dateLabel(rfp.deadline)}</span>
          </>
        ) : (
          <span className="muted">
            {closed
              ? "This RFP is no longer accepting proposals."
              : !admin
                ? "A company owner or administrator can submit a proposal."
                : "Your company cannot respond to this RFP."}
          </span>
        )}
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {closing ? (
        <Card className="rfp-detail-card">
          <h2>Close this RFP?</h2>
          <p>
            Companies will no longer be able to submit or revise proposals. Your
            brief and submitted proposals remain available for review, and you
            can still choose a company.
          </p>
          <div className="rfp-proposal-footer">
            <Button disabled={busy} onClick={() => setClosing(false)}>
              Keep RFP open
            </Button>
            <Button
              disabled={busy}
              variant="primary"
              onClick={() =>
                void action(async () => {
                  await post(`/rfps/${id}/close`, {
                    expectedVersion: rfp.version,
                  });
                  setClosing(false);
                  await load();
                  toast("RFP closed. Submitted proposals are still available.");
                })
              }
            >
              Close to new proposals
            </Button>
          </div>
        </Card>
      ) : confirm ? (
        <Card className="rfp-detail-card">
          <h2>Choose {confirm.companyDetails.name}?</h2>
          <p>
            This records your selection and closes the RFP to further proposals.
            Confirm contract terms directly with the company before work begins.
          </p>
          <CompanyIdentity company={confirm.companyDetails} />
          <h3>Commercial proposal</h3>
          <p className="rfp-preserve-text">{confirm.commercial}</p>
          <div className="rfp-proposal-footer">
            <Button disabled={busy} onClick={() => setConfirm(null)}>
              Back to proposals
            </Button>
            <Button
              variant="primary"
              disabled={busy}
              onClick={() =>
                void action(async () => {
                  await post(`/rfps/${id}/select`, {
                    proposalId: confirm.id,
                    expectedVersion: rfp.version,
                  });
                  setConfirm(null);
                  await load();
                  toast(
                    "Company selected. Confirm the agreement before work begins.",
                  );
                })
              }
            >
              Confirm company selection
            </Button>
          </div>
        </Card>
      ) : inviting && rfp.canManage ? (
        <Card className="rfp-invitation-panel">
          <h2>Invite companies to propose</h2>
          <p>
            An invitation asks a company to review the brief. You will choose a
            company after reviewing proposals.
          </p>
          <input
            type="search"
            aria-label="Search eligible companies"
            placeholder="Search by company name"
            maxLength={200}
            value={candidateQuery}
            onChange={(e) => {
              setCandidateQuery(e.target.value);
              setCandidateLoading(true);
            }}
          />
          {candidateError && (
            <div className="error" role="alert">
              {candidateError}
              <Button onClick={() => setCandidateRetry((n) => n + 1)}>
                Try again
              </Button>
            </div>
          )}
          {candidateLoading ? (
            <p className="muted" role="status">
              Finding companies…
            </p>
          ) : (
            <>
              <div className="rfp-invite-list">
                {candidates.map((c) => (
                  <label key={c.id}>
                    <input
                      type="checkbox"
                      disabled={
                        c.invited ||
                        busy ||
                        (!selected.includes(c.id) && selected.length >= 50)
                      }
                      checked={c.invited || selected.includes(c.id)}
                      onChange={() =>
                        setSelected((v) =>
                          v.includes(c.id)
                            ? v.filter((x) => x !== c.id)
                            : [...v, c.id],
                        )
                      }
                    />
                    <CompanyLogo company={c} />
                    <span>
                      <strong>{c.name}</strong>
                      <small>{c.services.join(" · ") || c.location}</small>
                    </span>
                    {c.invited && <Badge>Invited</Badge>}
                  </label>
                ))}
              </div>
              {!candidates.length && !candidateError && (
                <p className="muted" role="status">
                  {candidateQuery.trim()
                    ? "No eligible companies match that name. Try another company name."
                    : "No eligible companies are available to invite."}
                </p>
              )}
              {candidates.length >= 100 && (
                <p className="muted">
                  Showing up to 100 companies. Search by name to find another
                  company.
                </p>
              )}
            </>
          )}
          {selected.length > 0 && (
            <p className="muted">
              {selected.length} of 50 companies selected. Selections stay when
              you search.
            </p>
          )}
          <div className="rfp-invite-footer">
            <Button disabled={busy} onClick={() => setInviting(false)}>
              Back to brief
            </Button>
            <Button
              variant="primary"
              disabled={!selected.length || busy}
              onClick={() => void invite()}
            >
              Invite {selected.length || ""}{" "}
              {selected.length === 1 ? "company" : "companies"}
              <Send size={16} />
            </Button>
          </div>
        </Card>
      ) : (
        <>
          <Tabs
            value={tab}
            onChange={(v) => {
              if (dirty || uploading) {
                setError("Save your proposal draft before switching tabs.");
                return;
              }
              setTab(v);
              setError("");
            }}
            items={[
              { id: "brief", label: "Project brief" },
              { id: "requirements", label: "Submission & dates" },
              ...(owner
                ? [
                    {
                      id: "proposals",
                      label: "Proposals",
                      count: rfp.proposalCount,
                    },
                  ]
                : own || tab === "respond"
                  ? [{ id: "respond", label: "Your proposal" }]
                  : []),
            ]}
          />
          {tab === "brief" && (
            <Card className="rfp-detail-card">
              <BriefSummary draft={rfp} />
              <h3 className="rfp-review-heading">Plans and scope documents</h3>
              <Attachments files={rfp.files} onView={viewer.view} />
              {!rfp.files.length && (
                <p className="muted">No documents attached.</p>
              )}
            </Card>
          )}
          {tab === "requirements" && (
            <Card className="rfp-detail-card">
              <h2>What to include in your proposal</h2>
              <div className="rfp-submission-preview">
                {REQUIREMENTS.map((item, index) => (
                  <div key={item.key}>
                    <span className="rfp-number">{index + 1}</span>
                    <div>
                      <h3>{item.title}</h3>
                      <p>{item.description}</p>
                    </div>
                    <Badge>
                      {rfp.submission[item.key] ? "Required" : "Optional"}
                    </Badge>
                  </div>
                ))}
              </div>
              {rfp.notes && (
                <>
                  <h3>Submission instructions</h3>
                  <p className="rfp-preserve-text">{rfp.notes}</p>
                </>
              )}
              <h3>Dates to plan around</h3>
              <dl className="rfp-dates-list">
                {[
                  ["Questions close", rfp.clarification],
                  ["Proposals deadline", rfp.deadline],
                  ["Target selection", rfp.decision],
                  ["Target mobilisation", rfp.mobilisation],
                ].map(([name, date]) => (
                  <div key={name}>
                    <dt>{name}</dt>
                    <dd>{dateLabel(date)}</dd>
                  </div>
                ))}
              </dl>
              <h3>How proposals will be evaluated</h3>
              <div className="rfp-evaluation-read">
                {Object.entries(rfp.weights).map(([key, value]) => (
                  <div key={key}>
                    <span>{key[0].toUpperCase() + key.slice(1)}</span>
                    <strong>{value}%</strong>
                  </div>
                ))}
              </div>
            </Card>
          )}
          {tab === "respond" && !owner && (
            <Card className="rfp-detail-card">
              <h2>Your proposal</h2>
              <p>
                Respond to {rfp.companyDetails.name}’s scope. Explain
                assumptions and exclusions.
              </p>
              {own?.submittedAt && (
                <p className="rfp-inline-guidance">
                  Submitted version {own.revision}. Saved edits remain private
                  until you submit the revision.
                </p>
              )}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void saveProposal(true);
                }}
              >
                <fieldset disabled={busy || uploading || !rfp.canRespond}>
                  <Field
                    label="Technical approach"
                    optional={!rfp.submission.approach}
                  >
                    <textarea
                      required={rfp.submission.approach}
                      rows={6}
                      value={proposal.approach}
                      onChange={(e) => change("approach", e.target.value)}
                    />
                  </Field>
                  <Field
                    label="Team and experience"
                    optional={!rfp.submission.team}
                  >
                    <textarea
                      required={rfp.submission.team}
                      rows={3}
                      value={proposal.team}
                      onChange={(e) => change("team", e.target.value)}
                    />
                  </Field>
                  <section className="rfp-proposal-files">
                    <h3>
                      Supporting documents{" "}
                      {rfp.submission.documents ? "" : "(optional)"}
                    </h3>
                    <Attachments
                      files={proposal.files}
                      onView={viewer.view}
                      onRemove={(id) =>
                        change(
                          "files",
                          proposal.files.filter((f) => f.id !== id),
                        )
                      }
                    />
                    <UploadFiles
                      onBusyChange={setUploading}
                      rfpId={rfp.id}
                      purpose="proposal"
                      files={proposal.files}
                      onChange={(files) => change("files", files)}
                      label="Add supporting documents"
                    />
                  </section>
                  <Field
                    label="Delivery schedule"
                    optional={!rfp.submission.schedule}
                  >
                    <textarea
                      required={rfp.submission.schedule}
                      rows={3}
                      value={proposal.schedule}
                      onChange={(e) => change("schedule", e.target.value)}
                    />
                  </Field>
                  <Field
                    label="Commercial proposal"
                    optional={!rfp.submission.commercial}
                    hint="State your price, pricing basis, payment terms, assumptions and exclusions."
                  >
                    <textarea
                      required={rfp.submission.commercial}
                      rows={4}
                      value={proposal.commercial}
                      onChange={(e) => change("commercial", e.target.value)}
                    />
                  </Field>
                  <div className="rfp-proposal-footer">
                    <Button onClick={() => void saveProposal(false)}>
                      Save proposal draft
                    </Button>
                    <button type="submit" className="btn primary">
                      <Send size={17} />
                      {own?.submittedAt
                        ? "Submit revised proposal"
                        : "Submit proposal"}
                    </button>
                  </div>
                </fieldset>
              </form>
            </Card>
          )}
          {tab === "proposals" && owner && (
            <div className="rfp-proposals">
              {!data.proposals.length ? (
                <EmptyState
                  title="Proposals will appear here"
                  description="Invite companies to review your scope. Submitted proposals include their approach, supporting documents, schedule and commercial offer."
                  action={
                    !closed && rfp.canManage ? (
                      <Button onClick={() => setInviting(true)}>
                        Invite companies
                      </Button>
                    ) : undefined
                  }
                />
              ) : (
                data.proposals.map((p) => (
                  <Card key={p.id} className="rfp-detail-card">
                    <CompanyIdentity company={p.companyDetails} />
                    <Badge>
                      {p.status === "selected"
                        ? "Selected"
                        : p.status === "not_selected"
                          ? "Not selected"
                          : `Submitted · version ${p.revision}`}
                    </Badge>
                    <h3>Technical approach</h3>
                    <p className="rfp-preserve-text">
                      {p.approach || "Not supplied"}
                    </p>
                    <h3>Team and experience</h3>
                    <p className="rfp-preserve-text">
                      {p.team || "Not supplied"}
                    </p>
                    <Attachments files={p.files} onView={viewer.view} />
                    <h3>Delivery schedule</h3>
                    <p className="rfp-preserve-text">
                      {p.schedule || "Not supplied"}
                    </p>
                    <h3>Commercial proposal</h3>
                    <p className="rfp-preserve-text">
                      {p.commercial || "Not supplied"}
                    </p>
                    <div className="rfp-proposal-footer">
                      <Button to={`/inbox/companies?company=${p.company}`}>
                        <MessageSquare size={17} />
                        Message company
                      </Button>
                      {rfp.canManage && (
                        <Button
                          variant="primary"
                          disabled={busy || !!rfp.selectedCompany}
                          onClick={() => setConfirm(p)}
                        >
                          {p.status === "selected"
                            ? "Company selected"
                            : "Choose company"}
                          <ArrowRight size={17} />
                        </Button>
                      )}
                    </div>
                  </Card>
                ))
              )}
            </div>
          )}
        </>
      )}
      {viewer.viewer}
    </div>
  );
}
