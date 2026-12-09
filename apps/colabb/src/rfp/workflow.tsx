import { useEffect, useState } from "react";
import { ArrowRight, Check, MessageSquare, Plus, Star } from "lucide-react";
import { api, post } from "../api";
import { useApp } from "../context";
import type {
  RfpRecord,
  RfpProposal,
  RfpFile,
} from "../../../api/src/shared/rfp";
import { Button, Card, CompanyIdentity, Field } from "./ui";
import { Attachments } from "./files";

type Question = {
  id: string;
  question: string;
  answer: string;
  shared: boolean;
  version: number;
  created_at: string;
  company_name: string | null;
};
type Addendum = {
  id: string;
  version: number;
  title: string;
  body: string;
  deadline: string;
  acknowledged: boolean;
  created_at: string;
};
type Review = {
  proposal_id: string;
  proposal_revision: number;
  current_revision: number;
  experience: number;
  approach: number;
  commercial: number;
  notes: string;
  shortlisted: boolean;
  version: number;
  score: string;
};
type Workflow = {
  questions: Question[];
  addenda: Addendum[];
  reviews: Review[];
  deliveryJob: { id: string; status: string } | null;
};
export function useRfpWorkflow(rfp: RfpRecord | null) {
  const { company } = useApp();
  const [data, setData] = useState<Workflow | null>(null),
    [error, setError] = useState(""),
    [revision, setRevision] = useState(0);
  useEffect(() => {
    setData(null);
    setError("");
  }, [rfp?.id, company?.id]);
  useEffect(() => {
    if (!rfp) return;
    const controller = new AbortController();
    setError("");
    api<Workflow>(`/rfps/${rfp.id}/workflow`, { signal: controller.signal })
      .then((v) => {
        if (!controller.signal.aborted) setData(v);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, [rfp?.id, rfp?.version, company?.id, revision]);
  return { data, error, reload: () => setRevision((v) => v + 1) };
}
type Flow = ReturnType<typeof useRfpWorkflow>;
export function QuestionsPanel({
  rfp,
  flow,
  onChanged,
}: {
  rfp: RfpRecord;
  flow: Flow;
  onChanged: () => Promise<unknown>;
}) {
  const { company, session, signIn } = useApp();
  const [question, setQuestion] = useState(""),
    [questionId, setQuestionId] = useState(() => crypto.randomUUID()),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [adding, setAdding] = useState(false),
    [title, setTitle] = useState(""),
    [body, setBody] = useState(""),
    [deadline, setDeadline] = useState(""),
    [addendumId, setAddendumId] = useState(() => crypto.randomUUID());
  const owner = rfp.company === company?.id;
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await fn();
      flow.reload();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="rfp-workflow">
      {(error || flow.error) && (
        <p className="error" role="alert">
          {error || flow.error}
          <Button onClick={flow.reload}>Try again</Button>
        </p>
      )}
      <Card className="rfp-detail-card">
        <div className="rfp-workflow-heading">
          <div>
            <h2>Questions & updates</h2>
            <p>
              Questions close {rfp.clarification || rfp.deadline}. Answers
              shared by the project owner appear here.
            </p>
          </div>
          {rfp.canManage && rfp.status === "open" && (
            <Button onClick={() => setAdding(!adding)}>
              <Plus size={16} />
              Add an addendum
            </Button>
          )}
        </div>
        {adding && (
          <form
            className="rfp-addendum-form"
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                await post(`/rfps/${rfp.id}/addenda`, {
                  id: addendumId,
                  expectedVersion: rfp.version,
                  title,
                  body,
                  deadline,
                });
                setAdding(false);
                setTitle("");
                setBody("");
                setDeadline("");
                setAddendumId(crypto.randomUUID());
                await onChanged();
              });
            }}
          >
            <h3>Publish a project update</h3>
            <p>
              All participating companies will be notified. They must
              acknowledge the update before submitting or revising a proposal.
            </p>
            <Field label="Addendum title">
              <input
                required
                minLength={3}
                maxLength={160}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="For example, revised site access requirements"
              />
            </Field>
            <Field label="What changed?">
              <textarea
                required
                minLength={10}
                maxLength={10000}
                rows={5}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder="State the change and what companies should include in their proposals."
              />
            </Field>
            <Field label="Extend proposal deadline" optional>
              <input
                type="date"
                min={rfp.deadline}
                max={rfp.decision}
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
              />
            </Field>
            <div className="rfp-proposal-footer">
              <Button onClick={() => setAdding(false)}>Cancel</Button>
              <button className="btn primary" disabled={busy}>
                Publish addendum
              </button>
            </div>
          </form>
        )}
        {!flow.data && !flow.error && (
          <p role="status">Loading questions and updates…</p>
        )}
        {flow.data?.addenda.map((a) => (
          <article className="rfp-addendum" key={a.id}>
            <span className="rfp-workflow-kicker">
              ADDENDUM {a.version} ·{" "}
              {new Date(a.created_at).toLocaleDateString()}
            </span>
            <h3>{a.title}</h3>
            <p className="rfp-preserve-text">{a.body}</p>
            <p>
              Proposal deadline: <strong>{a.deadline.slice(0, 10)}</strong>
            </p>
            {!owner &&
              (a.acknowledged ? (
                <span className="rfp-acknowledged">
                  <Check size={15} />
                  Acknowledged by your company
                </span>
              ) : rfp.canRespond && a === flow.data?.addenda[0] ? (
                <Button
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await post(`/rfps/${rfp.id}/acknowledgements`, {
                        version: a.version,
                      });
                    })
                  }
                >
                  I have read this and all earlier addenda
                </Button>
              ) : null)}
          </article>
        ))}
        {flow.data?.questions.map((q) => (
          <QuestionRow
            key={`${q.id}:${q.version}`}
            question={q}
            canManage={rfp.canManage}
            busy={busy}
            onAnswer={(answer, shared) =>
              run(async () => {
                await api(`/rfps/${rfp.id}/questions/${q.id}`, {
                  method: "PATCH",
                  body: JSON.stringify({
                    expectedVersion: q.version,
                    answer,
                    shared,
                  }),
                });
              })
            }
          />
        ))}
        {flow.data &&
          !flow.data.questions.length &&
          !flow.data.addenda.length && (
            <div className="rfp-workflow-empty">
              <MessageSquare size={23} />
              <h3>No questions or updates yet</h3>
              <p>
                {owner
                  ? "Company questions and published addenda will appear here."
                  : "Ask about the scope, site or proposal requirements."}
              </p>
            </div>
          )}
      </Card>
      {!session.user && rfp.status === "open" && (
        <Button onClick={() => signIn(`/network/rfps/${rfp.id}`, "register")}>
          Sign up to ask a question
        </Button>
      )}
      {!owner &&
        rfp.canRespond &&
        (rfp.clarification || rfp.deadline) >=
          new Date().toISOString().slice(0, 10) && (
          <Card className="rfp-detail-card">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void run(async () => {
                  await post(`/rfps/${rfp.id}/questions`, {
                    id: questionId,
                    question,
                  });
                  setQuestion("");
                  setQuestionId(crypto.randomUUID());
                });
              }}
            >
              <Field
                label="Ask the project owner"
                hint="Your question is private until the owner chooses to share an answer with participants."
              >
                <textarea
                  value={question}
                  required
                  minLength={5}
                  maxLength={4000}
                  rows={3}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="What do you need clarified before proposing?"
                />
              </Field>
              <div className="rfp-proposal-footer">
                <button
                  className="btn primary"
                  disabled={busy || question.trim().length < 5}
                >
                  Send question <ArrowRight size={16} />
                </button>
              </div>
            </form>
          </Card>
        )}
    </div>
  );
}
function QuestionRow({
  question: q,
  canManage,
  busy,
  onAnswer,
}: {
  question: Question;
  canManage: boolean;
  busy: boolean;
  onAnswer: (answer: string, shared: boolean) => Promise<boolean>;
}) {
  const [editing, setEditing] = useState(false),
    [answer, setAnswer] = useState(q.answer),
    [shared, setShared] = useState(q.shared);
  return (
    <article className="rfp-question">
      <span className="rfp-workflow-kicker">
        {q.shared ? "SHARED CLARIFICATION" : "PRIVATE QUESTION"}
        {q.company_name ? ` · ${q.company_name}` : ""}
      </span>
      <h3>{q.question}</h3>
      {q.answer && (
        <div className="rfp-answer">
          <strong>Project owner’s answer</strong>
          <p className="rfp-preserve-text">{q.answer}</p>
        </div>
      )}
      {canManage && !editing && (
        <Button onClick={() => setEditing(true)} variant="quiet">
          {q.answer ? "Edit answer" : "Answer question"}
        </Button>
      )}
      {editing && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void onAnswer(answer, shared).then((saved) => {
              if (saved) setEditing(false);
            });
          }}
        >
          <Field label="Your answer">
            <textarea
              required
              maxLength={10000}
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              rows={4}
            />
          </Field>
          <label className="rfp-check">
            <input
              type="checkbox"
              checked={shared}
              onChange={(e) => setShared(e.target.checked)}
            />
            Share this question and answer with all RFP participants
          </label>
          <p className="muted">
            Keep company-specific or confidential details private.
          </p>
          <div className="rfp-proposal-footer">
            <Button onClick={() => setEditing(false)}>Cancel</Button>
            <button className="btn primary" disabled={busy || !answer.trim()}>
              Save answer
            </button>
          </div>
        </form>
      )}
      {!q.answer && !canManage && (
        <p className="muted">Waiting for the project owner’s answer.</p>
      )}
    </article>
  );
}
export function ProposalComparison({
  rfp,
  proposals,
  flow,
  onChoose,
  onView,
}: {
  rfp: RfpRecord;
  proposals: RfpProposal[];
  flow: Flow;
  onChoose: (p: RfpProposal) => void;
  onView: (f: RfpFile) => void;
}) {
  const [selected, setSelected] = useState<string[]>(
    proposals.slice(0, 2).map((p) => p.id),
  );
  const visible = proposals.filter((p) => selected.includes(p.id));
  return (
    <div className="rfp-comparison">
      <div className="rfp-compare-heading">
        <h2>Compare proposals</h2>
        <p>
          Choose up to three. Scores and notes are private to you; they are
          never sent to proposing companies.
        </p>
        <div className="rfp-compare-picker">
          {proposals.map((p) => (
            <label key={p.id}>
              <input
                type="checkbox"
                checked={selected.includes(p.id)}
                disabled={!selected.includes(p.id) && selected.length >= 3}
                onChange={(e) =>
                  setSelected(
                    e.target.checked
                      ? [...selected, p.id]
                      : selected.filter((id) => id !== p.id),
                  )
                }
              />
              {p.companyDetails.name}
              {p.status === "selected" && " · Selected"}
            </label>
          ))}
        </div>
      </div>
      {flow.error && (
        <p role="alert" className="error">
          {flow.error}
          <Button onClick={flow.reload}>Try again</Button>
        </p>
      )}
      <div
        className="rfp-compare-scroll"
        role="region"
        aria-label="Proposal comparison"
        tabIndex={0}
      >
        <div
          className="rfp-compare-columns"
          style={{
            gridTemplateColumns: `repeat(${Math.max(1, visible.length)}, minmax(240px, 1fr))`,
          }}
        >
          {visible.map((p) => (
            <Card key={p.id} className="rfp-compare-card">
              <CompanyIdentity company={p.companyDetails} />
              <p className="muted">
                Proposal revision {p.revision} · {p.status.replaceAll("_", " ")}
              </p>
              {(
                [
                  ["team", "Team & experience"],
                  ["approach", "Technical approach"],
                  ["schedule", "Schedule"],
                  ["commercial", "Commercial proposal"],
                ] as const
              ).map(([field, label]) => (
                <details key={field} open>
                  <summary>{label}</summary>
                  <p className="rfp-preserve-text">
                    {p[field] || "Not supplied"}
                  </p>
                </details>
              ))}
              <Attachments files={p.files} onView={onView} />
              {rfp.canManage && (
                <ReviewForm
                  key={`${p.id}:${flow.data?.reviews.find((r) => r.proposal_id === p.id)?.version || 0}`}
                  rfp={rfp}
                  proposal={p}
                  review={flow.data?.reviews.find(
                    (r) => r.proposal_id === p.id,
                  )}
                  onSaved={flow.reload}
                />
              )}
              <Button to={`/inbox/companies?company=${p.company}`}>
                Message company
              </Button>
              {rfp.canManage && (
                <Button
                  variant="primary"
                  disabled={!!rfp.selectedCompany}
                  onClick={() => onChoose(p)}
                >
                  {p.status === "selected"
                    ? "Company selected"
                    : "Choose company"}
                  <ArrowRight size={15} />
                </Button>
              )}
            </Card>
          ))}
        </div>
      </div>
      {!selected.length && (
        <p>Select a company above to review its proposal.</p>
      )}
    </div>
  );
}
function ReviewForm({
  rfp,
  proposal,
  review,
  onSaved,
}: {
  rfp: RfpRecord;
  proposal: RfpProposal;
  review?: Review;
  onSaved: () => void;
}) {
  const [scores, setScores] = useState({
      experience: review?.experience ?? 5,
      approach: review?.approach ?? 5,
      commercial: review?.commercial ?? 5,
    }),
    [notes, setNotes] = useState(review?.notes || ""),
    [shortlisted, setShortlisted] = useState(!!review?.shortlisted),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const total =
    (scores.experience * rfp.weights.experience +
      scores.approach * rfp.weights.approach +
      scores.commercial * rfp.weights.commercial) /
    10;
  return (
    <form
      className="rfp-review-form"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError("");
        try {
          await api(`/rfps/${rfp.id}/reviews/${proposal.id}`, {
            method: "PUT",
            body: JSON.stringify({
              ...scores,
              notes,
              shortlisted,
              proposalRevision: proposal.revision,
              expectedVersion: review?.version || 0,
            }),
          });
          onSaved();
        } catch (e) {
          setError((e as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <h3>Your private evaluation</h3>
      {review && review.proposal_revision !== proposal.revision && (
        <p className="rfp-review-stale">
          The company revised its proposal. Recheck your scores before saving.
        </p>
      )}
      {(["experience", "approach", "commercial"] as const).map((key) => (
        <Field
          key={key}
          label={`${key[0].toUpperCase() + key.slice(1)} · ${rfp.weights[key]}%`}
        >
          <select
            aria-label={`${key} score for ${proposal.companyDetails.name}`}
            value={scores[key]}
            onChange={(e) =>
              setScores({ ...scores, [key]: Number(e.target.value) })
            }
          >
            {Array.from({ length: 11 }, (_, i) => (
              <option value={i} key={i}>
                {i} / 10
              </option>
            ))}
          </select>
        </Field>
      ))}
      <strong className="rfp-weighted-score">
        {total.toFixed(1)}
        <small> / 100 weighted score</small>
      </strong>
      <Field label="Private notes" optional>
        <textarea
          rows={3}
          value={notes}
          maxLength={3000}
          onChange={(e) => setNotes(e.target.value)}
        />
      </Field>
      <label className="rfp-check">
        <input
          type="checkbox"
          checked={shortlisted}
          onChange={(e) => setShortlisted(e.target.checked)}
        />
        <Star size={14} />
        Add to your shortlist
      </label>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button className="btn" disabled={busy}>
        {busy ? "Saving…" : "Save evaluation"}
      </button>
    </form>
  );
}
export function DeliveryHandoff({ rfp, flow }: { rfp: RfpRecord; flow: Flow }) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  if (!rfp.canManage || rfp.status !== "selected") return null;
  return (
    <Card className="rfp-handoff">
      <div>
        <span className="rfp-workflow-kicker">NEXT: DELIVERY</span>
        <h2>Carry the selected proposal forward.</h2>
        <p>
          Create a private job draft with the scope and selected proposal.
          Review the terms before inviting the selected company and agreeing the
          work.
        </p>
      </div>
      {flow.data?.deliveryJob ? (
        <Button
          to={`/jobs/${flow.data.deliveryJob.id}${flow.data.deliveryJob.status === "draft" ? "/edit" : ""}`}
        >
          Open delivery{" "}
          {flow.data.deliveryJob.status === "draft" ? "draft" : "job"}
          <ArrowRight size={16} />
        </Button>
      ) : (
        <Button
          variant="primary"
          disabled={busy || !flow.data}
          onClick={async () => {
            setBusy(true);
            setError("");
            try {
              await post(`/rfps/${rfp.id}/delivery`, {
                expectedVersion: rfp.version,
              });
              flow.reload();
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          Create delivery draft <ArrowRight size={16} />
        </Button>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </Card>
  );
}
