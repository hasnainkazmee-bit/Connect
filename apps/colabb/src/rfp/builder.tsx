import React, { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  Link,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowDown,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  FileText,
  GripVertical,
  MapPin,
  Plus,
  Send,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { api, post } from "../api";
import { useApp } from "../context";
import { usePageGuard } from "../page-navigation";
import type { RfpBrief, RfpRecord } from "../../../api/src/shared/rfp";
import { Button, Card, Field, PageHeading, Badge, EmptyState } from "./ui";
import { Attachments, UploadFiles, useFileViewer } from "./files";
import {
  type RfpDraft,
  defaultDraft,
  validate,
  STEPS,
  SCOPES,
  REQUIREMENTS,
  StartPanel,
  SubmissionPanel,
  WeightFields,
  BriefSummary,
  dateLabel,
} from "./fields";
const uid = () => crypto.randomUUID();
function brief(draft: RfpDraft): RfpBrief {
  const fields = Object.fromEntries(
    Object.keys(defaultDraft())
      .filter((key) => key !== "files")
      .map((key) => [key, draft[key as keyof RfpDraft]]),
  );
  return { ...fields, fileIds: draft.files.map((f) => f.id) } as RfpBrief;
}
export function RfpBuilder() {
  const { id: routeId } = useParams(),
    [params] = useSearchParams(),
    location = useLocation();
  const id = routeId || params.get("draft") || undefined;
  const { company, admin, toast } = useApp();
  const navigate = useNavigate();
  const [draft, setDraft] = useState<RfpDraft>(defaultDraft),
    [record, setRecord] = useState<RfpRecord | null>(null),
    [loading, setLoading] = useState(!!id),
    [step, setStep] = useState(() =>
      Math.max(
        0,
        STEPS.findIndex((label) => label.toLowerCase() === params.get("step")),
      ),
    ),
    [errors, setErrors] = useState<Record<string, string>>({}),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [uploading, setUploading] = useState(false),
    [updatingResumeUrl, setUpdatingResumeUrl] = useState(false),
    [savedJSON, setSavedJSON] = useState(JSON.stringify(defaultDraft())),
    [dragged, setDragged] = useState<number | null>(null);
  const fileViewer = useFileViewer(),
    topRef = useRef<HTMLDivElement>(null),
    recordRef = useRef<RfpRecord | null>(null),
    savingRef = useRef<Promise<RfpRecord> | null>(null);
  const dirty = JSON.stringify(draft) !== savedJSON;
  usePageGuard(
    dirty && !updatingResumeUrl,
    (busy || uploading) && !updatingResumeUrl,
  );
  useEffect(() => {
    if (!id) {
      if (recordRef.current) {
        const empty = defaultDraft();
        recordRef.current = null;
        setRecord(null);
        setDraft(empty);
        setSavedJSON(JSON.stringify(empty));
        setStep(0);
        setErrors({});
        setError("");
      }
      setLoading(false);
      return;
    }
    if (recordRef.current?.id === id) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setError("");
    setRecord(null);
    recordRef.current = null;
    api<{ rfp: RfpRecord }>(`/rfps/${id}`, { signal: controller.signal })
      .then(({ rfp }) => {
        if (controller.signal.aborted) return;
        recordRef.current = rfp;
        setRecord(rfp);
        const loaded = { ...brief(rfp), files: rfp.files };
        setDraft(loaded);
        setSavedJSON(JSON.stringify(loaded));
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [id, company?.id]);
  function updateResumeUrl(draftId: string, nextStep: number) {
    const query = new URLSearchParams(location.search);
    if (!routeId) query.set("draft", draftId);
    query.set("step", STEPS[nextStep].toLowerCase());
    const search = `?${query}`;
    if (search === location.search) return;
    // Replacing only this page's query keeps the form and active uploader mounted.
    // Temporarily release the leave guard for this internal bookmark update only.
    flushSync(() => setUpdatingResumeUrl(true));
    try {
      navigate(
        { pathname: location.pathname, search, hash: location.hash },
        { replace: true, preventScrollReset: true, state: location.state },
      );
    } finally {
      flushSync(() => setUpdatingResumeUrl(false));
    }
  }
  const change = <K extends keyof RfpDraft>(key: K, value: RfpDraft[K]) => {
    setDraft((d) => ({ ...d, [key]: value }));
    setErrors((e) => {
      const n = { ...e };
      delete n[key];
      return n;
    });
  };
  async function persist() {
    if (savingRef.current) return savingRef.current;
    setBusy(true);
    setError("");
    const snapshot = draft;
    const request = (async () => {
      const current = recordRef.current;
      const result = current
        ? await api<{ rfp: RfpRecord }>(`/rfps/${current.id}`, {
            method: "PATCH",
            body: JSON.stringify({
              brief: brief(snapshot),
              expectedVersion: current.version,
            }),
          })
        : await post<{ rfp: RfpRecord }>("/rfps", { brief: brief(snapshot) });
      recordRef.current = result.rfp;
      flushSync(() => {
        setRecord(result.rfp);
        setSavedJSON(JSON.stringify(snapshot));
        setBusy(false);
      });
      updateResumeUrl(result.rfp.id, step);
      return result.rfp;
    })();
    savingRef.current = request;
    try {
      return await request;
    } catch (e) {
      setError((e as Error).message);
      throw e;
    } finally {
      savingRef.current = null;
      setBusy(false);
    }
  }
  const ensureDraft = async () => {
    const current = recordRef.current;
    return current?.id || (await persist()).id;
  };
  async function save() {
    if (uploading) return;
    try {
      await persist();
      toast("RFP draft saved. You can return to it from Your RFPs.");
    } catch {}
  }
  async function requestStep(next: number) {
    if (busy || uploading) return;
    if (next > step) {
      let found: Record<string, string> = {};
      for (let index = step; index < next; index++)
        found = { ...found, ...validate(draft, index) };
      if (Object.keys(found).length) {
        setErrors(found);
        return;
      }
      try {
        await persist();
      } catch {
        return;
      }
    }
    setErrors({});
    setStep(next);
    if (recordRef.current) updateResumeUrl(recordRef.current.id, next);
    topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  async function publish() {
    if (busy || uploading) return;
    const found = validate(draft);
    if (Object.keys(found).length) {
      setErrors(found);
      const first = [0, 1, 2, 3].find(
        (i) => Object.keys(validate(draft, i)).length,
      );
      if (first !== undefined) setStep(first);
      return;
    }
    if (step !== 4) {
      await requestStep(4);
      return;
    }
    try {
      const current = await persist();
      setBusy(true);
      const result = await post<{ rfp: RfpRecord }>(
        `/rfps/${current.id}/publish`,
        { expectedVersion: current.version },
      );
      flushSync(() => {
        setSavedJSON(JSON.stringify(draft));
        setBusy(false);
      });
      toast("RFP published. Invite companies to submit a proposal.");
      navigate(`/network/rfps/${result.rfp.id}?invite=1`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  function moveDeliverable(from: number, to: number) {
    if (to < 0 || to >= draft.deliverables.length) return;
    const next = [...draft.deliverables];
    next.splice(to, 0, next.splice(from, 1)[0]);
    change("deliverables", next);
  }
  const publishing = busy || uploading;
  const dates = [
    { key: "deadline", title: "Proposals deadline" },
    { key: "decision", title: "Selection decision" },
    { key: "mobilisation", title: "Mobilisation (target)" },
  ] as const;
  if (loading)
    return (
      <div className="rfp-root" role="status">
        Opening your RFP draft…
      </div>
    );
  if (!company || !admin)
    return (
      <div className="rfp-root">
        <EmptyState
          title="Post from your company"
          description="Company owners and administrators can create RFPs. Select the company you manage to continue."
          action={<Button to="/network/rfps">Back to RFPs</Button>}
        />
      </div>
    );
  if (
    (id && !record) ||
    (record && (record.company !== company.id || record.status !== "draft"))
  )
    return (
      <div className="rfp-root">
        <EmptyState
          title="This draft is unavailable"
          description={
            error ||
            "Only the owning company can edit an unpublished RFP. Published briefs remain fixed for a fair proposal process."
          }
          action={<Button to="/network/rfps">Back to RFPs</Button>}
        />
      </div>
    );
  return (
    <div className="rfp-root page rfp-builder" ref={topRef}>
      <div className="rfp-breadcrumb">
        <Link to="/network/rfps">
          <ArrowLeft size={15} />
          RFPs
        </Link>
        <span>/</span>
        <span>{id ? "Edit" : "Create"} an RFP</span>
      </div>
      <PageHeading
        title={id ? "Edit your RFP" : "Create an RFP"}
        action={
          <span className="rfp-autosaved">
            Posting as <strong>{company.name}</strong>
            <br />
            {busy
              ? "Saving…"
              : dirty
                ? "Unsaved changes"
                : record
                  ? "Draft saved"
                  : "Start your brief"}
          </span>
        }
      />
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <fieldset disabled={busy || uploading}>
        <div className="rfp-builder-grid">
          <Card className="rfp-form-card">
            <nav className="rfp-stepper" aria-label="RFP steps">
              {STEPS.map((label, index) => (
                <button
                  key={label}
                  type="button"
                  aria-current={step === index ? "step" : undefined}
                  className={
                    step === index ? "active" : index < step ? "complete" : ""
                  }
                  onClick={() => void requestStep(index)}
                >
                  <span>{index < step ? <Check size={16} /> : index + 1}</span>
                  <strong>{label}</strong>
                </button>
              ))}
            </nav>
            <div className="rfp-step-body">
              {Object.keys(errors).length > 0 && (
                <div className="rfp-error-summary" role="alert">
                  <strong>Check the highlighted details.</strong>
                  <ul>
                    {Object.values(errors).map((message) => (
                      <li key={message}>{message}</li>
                    ))}
                  </ul>
                </div>
              )}
              {step === 0 && (
                <>
                  <header className="rfp-section-intro">
                    <span className="eyebrow">A clear starting point</span>
                    <h2>Tell companies about the project</h2>
                    <p>
                      Introduce the work. You’ll define the scope and submission
                      requirements next.
                    </p>
                  </header>
                  <Field label="Project (RFP title)" error={errors.title}>
                    <input
                      value={draft.title}
                      onChange={(e) => change("title", e.target.value)}
                      placeholder="e.g. Commercial solar + storage"
                      maxLength={140}
                    />
                  </Field>
                  <Field label="Project type">
                    <select
                      value={draft.projectType}
                      onChange={(e) => change("projectType", e.target.value)}
                    >
                      <option>Commercial solar + storage</option>
                      <option>Commercial rooftop solar</option>
                      <option>Ground-mounted solar</option>
                      <option>Utility-scale solar</option>
                      <option>Battery energy storage</option>
                      <option>Operations & maintenance</option>
                      <option>Other solar project</option>
                    </select>
                  </Field>
                  <Field
                    label="Site and location"
                    error={errors.site}
                    hint="Give the site type and city. Add exact access details in the scope."
                  >
                    <input
                      value={draft.site}
                      onChange={(e) => change("site", e.target.value)}
                      placeholder="e.g. Occupied warehouse · Cleveland, OH"
                    />
                  </Field>
                  <Field
                    label="Project overview"
                    hint="What are you trying to achieve? Give companies the context behind this project."
                  >
                    <textarea
                      rows={5}
                      value={draft.description}
                      onChange={(e) => change("description", e.target.value)}
                    />
                  </Field>
                  {draft.mode === "upload" && (
                    <div className="rfp-existing-upload">
                      <h3>Upload the existing RFP</h3>
                      <p>
                        Your document becomes the primary reference. Add the key
                        scope and dates so companies can find and respond to it.
                      </p>
                      <Attachments
                        files={draft.files}
                        onView={fileViewer.view}
                        onRemove={(id) =>
                          change(
                            "files",
                            draft.files.filter((file) => file.id !== id),
                          )
                        }
                      />
                      <UploadFiles
                        onBusyChange={setUploading}
                        rfpId={record?.id}
                        ensureDraft={ensureDraft}
                        purpose="brief"
                        files={draft.files}
                        onChange={(files) => change("files", files)}
                        label="Choose your RFP document"
                      />
                      {errors.files && <p className="error">{errors.files}</p>}
                    </div>
                  )}
                </>
              )}
              {step === 1 && (
                <>
                  <header className="rfp-section-intro">
                    <h2>Define the scope of work</h2>
                    <p>Give companies enough detail to propose an approach.</p>
                  </header>
                  <div className="rfp-title-size">
                    <Field label="Project (RFP title) *" error={errors.title}>
                      <input
                        value={draft.title}
                        onChange={(e) => change("title", e.target.value)}
                      />
                    </Field>
                    <Field label="System size *" error={errors.systemSize}>
                      <span className="rfp-size-pair">
                        <input
                          type="number"
                          min="0.01"
                          step="any"
                          inputMode="decimal"
                          aria-label="System size"
                          value={draft.systemSize}
                          onChange={(e) => change("systemSize", e.target.value)}
                        />
                        <select
                          aria-label="System size unit"
                          value={draft.systemUnit}
                          onChange={(e) => change("systemUnit", e.target.value)}
                        >
                          <option>kW DC</option>
                          <option>MW DC</option>
                          <option>kW AC</option>
                          <option>MW AC</option>
                          <option>kWh</option>
                          <option>MWh</option>
                        </select>
                      </span>
                    </Field>
                  </div>
                  <Field label="Site *" error={errors.site}>
                    <span className="rfp-input-icon">
                      <MapPin size={17} />
                      <input
                        value={draft.site}
                        onChange={(e) => change("site", e.target.value)}
                      />
                    </span>
                  </Field>
                  <fieldset className="rfp-scope-field">
                    <legend>Scope of work (select all that apply) *</legend>
                    <div className="rfp-scope-options">
                      {SCOPES.map((scope) => (
                        <label key={scope}>
                          <input
                            type="checkbox"
                            checked={draft.scope.includes(scope)}
                            onChange={() =>
                              change(
                                "scope",
                                draft.scope.includes(scope)
                                  ? draft.scope.filter((item) => item !== scope)
                                  : [...draft.scope, scope],
                              )
                            }
                          />
                          <span>{scope}</span>
                        </label>
                      ))}
                    </div>
                    {errors.scope && <p className="error">{errors.scope}</p>}
                  </fieldset>
                  <section className="rfp-deliverables">
                    <h3>Deliverables *</h3>
                    <div>
                      {draft.deliverables.map((item, index) => (
                        <div
                          className="rfp-deliverable"
                          key={item.id}
                          draggable
                          onDragStart={() => setDragged(index)}
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={(e) => {
                            e.preventDefault();
                            if (dragged !== null)
                              moveDeliverable(dragged, index);
                            setDragged(null);
                          }}
                        >
                          <GripVertical size={17} className="rfp-grip" />
                          <input
                            aria-label={`Deliverable ${index + 1}`}
                            value={item.text}
                            onChange={(e) =>
                              change(
                                "deliverables",
                                draft.deliverables.map((d) =>
                                  d.id === item.id
                                    ? { ...d, text: e.target.value }
                                    : d,
                                ),
                              )
                            }
                          />
                          <div className="rfp-reorder">
                            <button
                              className="icon-button"
                              aria-label={`Move deliverable ${index + 1} up`}
                              disabled={index === 0}
                              onClick={() => moveDeliverable(index, index - 1)}
                            >
                              <ArrowUp size={13} />
                            </button>
                            <button
                              className="icon-button"
                              aria-label={`Move deliverable ${index + 1} down`}
                              disabled={index === draft.deliverables.length - 1}
                              onClick={() => moveDeliverable(index, index + 1)}
                            >
                              <ArrowDown size={13} />
                            </button>
                          </div>
                          <button
                            className="icon-button"
                            aria-label={`Remove deliverable ${index + 1}`}
                            onClick={() =>
                              change(
                                "deliverables",
                                draft.deliverables.filter(
                                  (d) => d.id !== item.id,
                                ),
                              )
                            }
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      ))}
                    </div>
                    <Button
                      className="rfp-add-button"
                      onClick={() =>
                        change("deliverables", [
                          ...draft.deliverables,
                          { id: uid(), text: "" },
                        ])
                      }
                    >
                      <Plus size={16} />
                      Add deliverable
                    </Button>
                    {errors.deliverables && (
                      <p className="error">{errors.deliverables}</p>
                    )}
                  </section>
                  <details className="rfp-field-group" open>
                    <summary>
                      <ChevronDown size={17} />
                      Technical requirements
                    </summary>
                    <div className="rfp-three-fields">
                      <Field label="PV module (or equivalent)">
                        <input
                          value={draft.module}
                          onChange={(e) => change("module", e.target.value)}
                        />
                      </Field>
                      <Field label="Inverter">
                        <input
                          value={draft.inverter}
                          onChange={(e) => change("inverter", e.target.value)}
                        />
                      </Field>
                      <Field label="Storage (if applicable)">
                        <input
                          value={draft.storage}
                          onChange={(e) => change("storage", e.target.value)}
                          placeholder="Capacity and chemistry"
                        />
                      </Field>
                    </div>
                  </details>
                  <details className="rfp-field-group" open>
                    <summary>
                      <ChevronDown size={17} />
                      Site constraints
                    </summary>
                    <div className="rfp-three-fields">
                      <Field label="Access">
                        <textarea
                          rows={2}
                          value={draft.access}
                          onChange={(e) => change("access", e.target.value)}
                        />
                      </Field>
                      <Field label="Shutdown">
                        <textarea
                          rows={2}
                          value={draft.shutdown}
                          onChange={(e) => change("shutdown", e.target.value)}
                        />
                      </Field>
                      <Field label="Interconnection">
                        <textarea
                          rows={2}
                          value={draft.interconnection}
                          onChange={(e) =>
                            change("interconnection", e.target.value)
                          }
                        />
                      </Field>
                    </div>
                  </details>
                  <details className="rfp-field-group" open>
                    <summary>
                      <ChevronDown size={17} />
                      Plans and scope documents
                    </summary>
                    <div className="rfp-documents-tray">
                      <Attachments
                        compact
                        files={draft.files}
                        onView={fileViewer.view}
                        onRemove={(id) =>
                          change(
                            "files",
                            draft.files.filter((file) => file.id !== id),
                          )
                        }
                      />
                      <UploadFiles
                        onBusyChange={setUploading}
                        rfpId={record?.id}
                        ensureDraft={ensureDraft}
                        purpose="brief"
                        files={draft.files}
                        onChange={(files) => change("files", files)}
                      />
                    </div>
                    <small className="rfp-file-hint">
                      PDF, DWG, ZIP and supporting files · up to 90 MB each ·
                      uploaded securely
                    </small>
                    {errors.files && <p className="error">{errors.files}</p>}
                  </details>
                </>
              )}
              {step === 2 && (
                <>
                  <header className="rfp-section-intro">
                    <h2>Make proposals easy to compare</h2>
                    <p>
                      Choose what every company needs to include. They will see
                      these requirements when preparing a proposal.
                    </p>
                  </header>
                  <div className="rfp-submission-preview">
                    {REQUIREMENTS.map((item, index) => (
                      <div key={item.key}>
                        <span className="rfp-number">{index + 1}</span>
                        <div>
                          <h3>{item.title}</h3>
                          <p>{item.description}</p>
                        </div>
                        <Badge>
                          {draft.submission[item.key] ? "Required" : "Optional"}
                        </Badge>
                      </div>
                    ))}
                  </div>
                  <Field
                    label="Instructions for responding companies"
                    optional
                    hint="Add submission guidance, assumptions to include or questions to address."
                  >
                    <textarea
                      rows={5}
                      value={draft.notes}
                      onChange={(e) => change("notes", e.target.value)}
                    />
                  </Field>
                  <div className="rfp-inline-guidance">
                    <CheckCircle2 size={20} />
                    <p>
                      Each proposal follows the same structure. You can review
                      the approach and supporting evidence before comparing the
                      commercial terms.
                    </p>
                  </div>
                </>
              )}
              {step === 3 && (
                <>
                  <header className="rfp-section-intro">
                    <h2>Set the schedule and evaluation</h2>
                    <p>
                      Help companies plan a response and understand how you will
                      assess it.
                    </p>
                  </header>
                  <div className="rfp-schedule-fields">
                    {dates.map((item) => (
                      <Field
                        key={item.key}
                        label={item.title}
                        error={errors[item.key]}
                      >
                        <input
                          type="date"
                          value={draft[item.key]}
                          onChange={(e) => change(item.key, e.target.value)}
                        />
                      </Field>
                    ))}
                    <Field
                      label="Questions close"
                      optional
                      error={errors.clarification}
                    >
                      <input
                        type="date"
                        value={draft.clarification}
                        onChange={(e) =>
                          change("clarification", e.target.value)
                        }
                      />
                    </Field>
                  </div>
                  <div className="rfp-evaluation-main">
                    <WeightFields
                      draft={draft}
                      setDraft={setDraft}
                      error={errors.weights}
                    />
                    <p className="muted">
                      Weights explain your priorities. They guide the review;
                      Colabb does not automatically choose a company.
                    </p>
                  </div>
                </>
              )}
              {step === 4 && (
                <>
                  <header className="rfp-section-intro">
                    <h2>Review your RFP</h2>
                    <p>
                      Check the complete brief before inviting companies to
                      propose.
                    </p>
                  </header>
                  <BriefSummary draft={draft} />
                  <h3 className="rfp-review-heading">
                    Plans and scope documents
                  </h3>
                  <Attachments files={draft.files} onView={fileViewer.view} />
                  <h3 className="rfp-review-heading">Companies must submit</h3>
                  <div className="rfp-required-chips">
                    {REQUIREMENTS.filter(
                      (item) => draft.submission[item.key],
                    ).map((item) => (
                      <span key={item.key}>
                        <Check size={15} />
                        {item.title}
                      </span>
                    ))}
                  </div>
                  {draft.notes && (
                    <div className="rfp-review-notes">
                      <h3>Submission instructions</h3>
                      <p>{draft.notes}</p>
                    </div>
                  )}
                  <div className="rfp-local-note">
                    <ShieldCheck size={18} />
                    <p>
                      Publishing makes this brief available to the companies
                      allowed by its visibility. Choose whom to invite in the
                      next step.
                    </p>
                  </div>
                </>
              )}
              {step === 0 && (
                <Field
                  label="Who can see this RFP?"
                  hint="Proposals and proposal documents stay private to the responding company and your team."
                >
                  <select
                    value={draft.visibility}
                    onChange={(e) =>
                      change(
                        "visibility",
                        e.target.value as "public" | "invite_only",
                      )
                    }
                  >
                    <option value="public">Companies on Colabb</option>
                    <option value="invite_only">Only invited companies</option>
                  </select>
                </Field>
              )}
            </div>
            <footer className="rfp-form-footer">
              <div>
                <Button onClick={() => void save()}>Save draft</Button>
                {step > 0 && (
                  <Button
                    variant="quiet"
                    onClick={() => void requestStep(step - 1)}
                  >
                    <ArrowLeft size={16} />
                    Back
                  </Button>
                )}
              </div>
              {step < 4 ? (
                <Button
                  variant="primary"
                  onClick={() => void requestStep(step + 1)}
                >
                  Continue to {STEPS[step + 1].toLowerCase()}
                  <ArrowRight size={17} />
                </Button>
              ) : (
                <Button
                  variant="primary"
                  onClick={() => void publish()}
                  disabled={publishing}
                >
                  <Send size={17} />
                  Publish & invite proposals
                </Button>
              )}
            </footer>
          </Card>
          <aside className="rfp-builder-aside">
            <StartPanel draft={draft} setDraft={setDraft} />
            <SubmissionPanel
              draft={draft}
              setDraft={setDraft}
              error={errors.submission}
            />
            <Card className="rfp-side-card rfp-issuance">
              <h2>Review and issuance</h2>
              <div className="rfp-date-summary">
                {dates.map((item) => (
                  <button
                    type="button"
                    key={item.key}
                    onClick={() => void requestStep(3)}
                  >
                    <CalendarDays size={18} />
                    <span>
                      <small>{item.title}</small>
                      <strong>{dateLabel(draft[item.key])}</strong>
                    </span>
                  </button>
                ))}
              </div>
              <WeightFields
                draft={draft}
                setDraft={setDraft}
                error={errors.weights}
              />
              <Button
                variant="primary"
                className="rfp-publish"
                onClick={() => void publish()}
                disabled={publishing}
              >
                <Send size={18} />
                Publish & invite proposals
              </Button>
              <p className="rfp-publish-help">
                {step === 4
                  ? "Choose a company after reviewing proposals."
                  : "Review the complete brief before publishing."}
              </p>
            </Card>
          </aside>
        </div>
      </fieldset>
      {fileViewer.viewer}
    </div>
  );
}
