import React from "react";
import {
  MapPin,
  Zap,
  Settings2,
  Users,
  CalendarDays,
  Coins,
  FileText,
  Upload,
  ShieldCheck,
  ClipboardList,
} from "lucide-react";
import { Card, Badge, Field } from "./ui";
import type { RfpBrief, RfpFile } from "../../../api/src/shared/rfp";
export type RfpDraft = RfpBrief & { files: RfpFile[] };
export const SCOPES = [
  "Design",
  "Procurement",
  "Construction",
  "Commissioning",
  "O&M",
] as const;
export const STEPS = ["Overview", "Scope", "Submission", "Schedule", "Review"];
export const dateLabel = (value: string) =>
  value
    ? new Intl.DateTimeFormat(undefined, {
        month: "short",
        day: "numeric",
        year: "numeric",
      }).format(new Date(value + "T12:00:00"))
    : "Not set";
export const defaultDraft = (): RfpDraft => ({
  title: "",
  projectType: "Commercial solar + storage",
  description: "",
  systemSize: "",
  systemUnit: "kW DC",
  site: "",
  scope: [],
  deliverables: [],
  module: "",
  inverter: "",
  storage: "",
  access: "",
  shutdown: "",
  interconnection: "",
  files: [],
  fileIds: [],
  mode: "build",
  visibility: "public",
  submission: {
    approach: true,
    team: true,
    schedule: true,
    commercial: true,
    documents: true,
  },
  deadline: "",
  decision: "",
  mobilisation: "",
  clarification: "",
  notes: "",
  weights: { experience: 40, approach: 35, commercial: 25 },
});
export const REQUIREMENTS: {
  key: keyof RfpBrief["submission"];
  title: string;
  description: string;
  icon: typeof FileText;
}[] = [
  {
    key: "approach",
    title: "Technical approach",
    description: "Proposed solution, key design notes and major assumptions.",
    icon: Settings2,
  },
  {
    key: "team",
    title: "Team and experience",
    description: "Project team, relevant projects and references.",
    icon: Users,
  },
  {
    key: "schedule",
    title: "Delivery schedule",
    description: "Key milestones from award to commissioning.",
    icon: CalendarDays,
  },
  {
    key: "commercial",
    title: "Commercial proposal",
    description: "Fully priced scope, with equipment, labour and assumptions.",
    icon: Coins,
  },
  {
    key: "documents",
    title: "Required documents",
    description: "Certifications, insurance and other supporting documents.",
    icon: FileText,
  },
];
export function validate(draft: RfpDraft, step?: number) {
  const errors: Record<string, string> = {};
  const check = (n: number) => step === undefined || step === n;
  if (check(0) || check(1)) {
    if (draft.title.trim().length < 5)
      errors.title = "Add a project title of at least 5 characters.";
    if (!draft.site.trim()) errors.site = "Add the site and location.";
  }
  if (check(1)) {
    if (!draft.systemSize || Number(draft.systemSize) <= 0)
      errors.systemSize = "Enter a system size greater than zero.";
    if (!draft.scope.length)
      errors.scope = "Choose at least one part of the scope.";
    if (
      draft.mode === "build" &&
      !draft.deliverables.some((item) => item.text.trim())
    )
      errors.deliverables = "Add at least one deliverable.";
    if (draft.deliverables.some((item) => !item.text.trim()))
      errors.deliverables = "Fill in or remove the empty deliverable.";
    if (draft.mode === "upload" && !draft.files.length)
      errors.files = "Upload your RFP document to use this option.";
  }
  if (check(2) && !Object.values(draft.submission).some(Boolean))
    errors.submission = "Choose at least one item companies must submit.";
  if (check(3)) {
    if (!draft.deadline) errors.deadline = "Set a proposals deadline.";
    else if (draft.deadline < new Date().toISOString().slice(0, 10))
      errors.deadline = "Choose today or a future proposals deadline.";
    if (!draft.decision) errors.decision = "Set a target selection date.";
    else if (draft.deadline && draft.decision < draft.deadline)
      errors.decision =
        "Selection should be on or after the proposals deadline.";
    if (!draft.mobilisation)
      errors.mobilisation = "Set a target mobilisation date.";
    else if (draft.decision && draft.mobilisation < draft.decision)
      errors.mobilisation = "Mobilisation should be on or after selection.";
    if (Object.values(draft.weights).reduce((total, n) => total + n, 0) !== 100)
      errors.weights = "Evaluation weights must add up to 100%.";
    if (
      draft.clarification &&
      draft.deadline &&
      draft.clarification > draft.deadline
    )
      errors.clarification =
        "Questions must close on or before proposals are due.";
  }
  return errors;
}
export function StartPanel({
  draft,
  setDraft,
}: {
  draft: RfpDraft;
  setDraft: React.Dispatch<React.SetStateAction<RfpDraft>>;
}) {
  return (
    <Card className="rfp-side-card">
      <h2>Start an RFP</h2>
      <div className="rfp-start-options">
        {(
          [
            {
              id: "build",
              title: "Build your brief",
              text: "Create a structured RFP with guidance for solar projects.",
              icon: FileText,
            },
            {
              id: "upload",
              title: "Upload an existing RFP",
              text: "Use your RFP document as the primary reference.",
              icon: Upload,
            },
          ] as const
        ).map((option) => (
          <button
            type="button"
            key={option.id}
            className={`rfp-start-option ${draft.mode === option.id ? "selected" : ""}`}
            aria-pressed={draft.mode === option.id}
            onClick={() =>
              setDraft((current) => ({ ...current, mode: option.id }))
            }
          >
            <span className="rfp-radio">
              {draft.mode === option.id && <span />}
            </span>
            <div>
              <option.icon size={22} />
              <strong>{option.title}</strong>
              <small>{option.text}</small>
            </div>
          </button>
        ))}
      </div>
    </Card>
  );
}
export function SubmissionPanel({
  draft,
  setDraft,
  error,
}: {
  draft: RfpDraft;
  setDraft: React.Dispatch<React.SetStateAction<RfpDraft>>;
  error?: string;
}) {
  return (
    <Card className="rfp-side-card">
      <h2>What companies must submit</h2>
      <div className="rfp-requirements">
        {REQUIREMENTS.map((item) => (
          <div className="rfp-requirement" key={item.key}>
            <item.icon size={20} />
            <div>
              <strong>{item.title}</strong>
              <p>{item.description}</p>
            </div>
            <span className="rfp-required-label">
              {draft.submission[item.key] ? "Required" : "Optional"}
            </span>
            <button
              className="rfp-switch"
              type="button"
              role="switch"
              aria-checked={draft.submission[item.key]}
              aria-label={`Require ${item.title.toLowerCase()}`}
              onClick={() =>
                setDraft((current) => ({
                  ...current,
                  submission: {
                    ...current.submission,
                    [item.key]: !current.submission[item.key],
                  },
                }))
              }
            >
              <span />
            </button>
          </div>
        ))}
      </div>
      {error && <p className="error">{error}</p>}
    </Card>
  );
}
export function WeightFields({
  draft,
  setDraft,
  error,
}: {
  draft: RfpDraft;
  setDraft: React.Dispatch<React.SetStateAction<RfpDraft>>;
  error?: string;
}) {
  const total = Object.values(draft.weights).reduce((n, value) => n + value, 0);
  return (
    <div className="rfp-weights">
      <h3>
        Evaluation criteria <span>(weighted)</span>
      </h3>
      {(
        [
          { key: "experience", title: "Experience", icon: ShieldCheck },
          { key: "approach", title: "Approach", icon: ClipboardList },
          { key: "commercial", title: "Commercial", icon: Coins },
        ] as const
      ).map((item) => (
        <label className="rfp-weight" key={item.key}>
          <item.icon size={19} />
          <span>{item.title}</span>
          <span className="rfp-percent-input">
            <input
              type="number"
              min="0"
              max="100"
              step="1"
              aria-label={`${item.title} weight`}
              value={draft.weights[item.key]}
              onChange={(e) =>
                setDraft((current) => ({
                  ...current,
                  weights: {
                    ...current.weights,
                    [item.key]: Math.min(
                      100,
                      Math.max(0, Number(e.target.value) || 0),
                    ),
                  },
                }))
              }
            />
            <span>%</span>
          </span>
        </label>
      ))}
      <small className={total === 100 ? "muted" : "error"}>
        Total: {total}%{total === 100 ? "" : " · must equal 100%"}
      </small>
      {error && <p className="error">{error}</p>}
    </div>
  );
}
export function BriefSummary({ draft }: { draft: RfpDraft }) {
  return (
    <div className="rfp-review-brief">
      <span className="eyebrow">Project brief</span>
      <h2>{draft.title || "Your project title"}</h2>
      <div className="rfp-meta">
        <span>
          <MapPin size={16} />
          {draft.site || "Site to be added"}
        </span>
        <span>
          <Zap size={16} />
          {draft.systemSize || "—"} {draft.systemUnit}
        </span>
      </div>
      <p>{draft.description}</p>
      <h3>Scope of work</h3>
      <div className="rfp-scope-tags">
        {draft.scope.map((scope) => (
          <span key={scope}>{scope}</span>
        ))}
      </div>
      <h3>Deliverables</h3>
      <ol>
        {draft.deliverables.map((item) => (
          <li key={item.id}>{item.text}</li>
        ))}
      </ol>
      <div className="rfp-review-grid">
        <div>
          <h3>Technical requirements</h3>
          <dl>
            <dt>Modules</dt>
            <dd>{draft.module || "Not specified"}</dd>
            <dt>Inverters</dt>
            <dd>{draft.inverter || "Not specified"}</dd>
            <dt>Storage</dt>
            <dd>{draft.storage || "Not specified"}</dd>
          </dl>
        </div>
        <div>
          <h3>Site constraints</h3>
          <dl>
            <dt>Access</dt>
            <dd>{draft.access || "Not specified"}</dd>
            <dt>Shutdowns</dt>
            <dd>{draft.shutdown || "Not specified"}</dd>
            <dt>Interconnection</dt>
            <dd>{draft.interconnection || "Not specified"}</dd>
          </dl>
        </div>
      </div>
    </div>
  );
}
