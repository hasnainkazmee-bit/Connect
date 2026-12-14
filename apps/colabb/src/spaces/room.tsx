import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  ArrowUpRight,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  CheckCircle2,
  Headphones,
  Hand,
  LoaderCircle,
  LogOut,
  LockKeyhole,
  MessageCircle,
  Mic,
  MicOff,
  MoreHorizontal,
  Pin,
  Plus,
  Send,
  Share2,
  Square,
  Users,
  Volume2,
  VolumeX,
  X,
  Maximize2,
  AudioLines,
} from "lucide-react";
import { useApp } from "../context";
import { api, post } from "../api";
import { useSpaces } from "./context";
import { MicrophoneButton } from "./microphone-button";
import { SpaceAvatar, when, hasSpeakerInvite } from "./shared";
import type { SpaceDetail, SpaceParticipant } from "./types";

function RoomPerson({
  person: p,
  manageable,
  isHost,
  busy,
  requested,
  onAction,
}: {
  person: SpaceParticipant;
  manageable: boolean;
  isHost: boolean;
  busy: boolean;
  requested: boolean;
  onAction: (command: string) => void;
}) {
  const menu = useRef<HTMLDetailsElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => {
    const element = menu.current;
    if (!menuOpen || !element) return;
    const dismiss = (event: Event) => {
      if (event.target instanceof Node && !element.contains(event.target))
        element.open = false;
    };
    document.addEventListener("pointerdown", dismiss, true);
    document.addEventListener("focusin", dismiss);
    return () => {
      document.removeEventListener("pointerdown", dismiss, true);
      document.removeEventListener("focusin", dismiss);
    };
  }, [menuOpen, manageable]);
  const invited = hasSpeakerInvite(p);
  function choose(command: string) {
    if (menu.current) menu.current.open = false;
    onAction(command);
  }
  return (
    <div className={`sp-person-row${requested ? " is-requesting" : ""}`}>
      <SpaceAvatar small person={p.person} />
      <div className="sp-person-info">
        <strong>{p.person.name}</strong>
        <small>
          {p.company_name} · {p.role === "cohost" ? "Co-host" : p.role}
        </small>
      </div>
      {manageable && (
        <>
          <details
            className="sp-person-menu"
            ref={menu}
            onToggle={(event) => setMenuOpen(event.currentTarget.open)}
            onKeyDown={(event) => {
              if (event.key !== "Escape" || !event.currentTarget.open) return;
              event.preventDefault();
              event.currentTarget.open = false;
              event.currentTarget.querySelector("summary")?.focus();
            }}
          >
            <summary aria-label={`Manage ${p.person.name}`}>
              <MoreHorizontal size={19} />
            </summary>
            <div>
              {p.role !== "listener" && (
                <>
                  <button disabled={busy} onClick={() => choose("mute")}>
                    Mute microphone
                  </button>
                  <button disabled={busy} onClick={() => choose("audience")}>
                    Move to audience
                  </button>
                  {isHost && p.role === "speaker" && (
                    <button disabled={busy} onClick={() => choose("cohost")}>
                      Make co-host
                    </button>
                  )}
                </>
              )}
              <button
                disabled={busy}
                className="sp-danger"
                onClick={() => choose("remove")}
              >
                Remove from Space
              </button>
            </div>
          </details>
          {p.role === "listener" && (
            <div className="sp-person-actions">
              <button
                className={`sp-icon sp-invite-person${requested ? " is-requested" : ""}`}
                disabled={busy || invited}
                aria-label={
                  invited
                    ? `Invitation sent to ${p.person.name}`
                    : `Invite ${p.person.name} to speak`
                }
                title={invited ? "Invitation sent" : "Invite to speak"}
                onClick={() => onAction("invite")}
              >
                {invited ? (
                  <Check size={19} />
                ) : (
                  <span className="sp-invite-symbol">
                    <Mic size={19} />
                    <Plus size={11} />
                  </span>
                )}
              </button>
              {requested && (
                <button
                  className="sp-icon"
                  disabled={busy}
                  title="Dismiss request"
                  aria-label={`Dismiss request from ${p.person.name}`}
                  onClick={() => onAction("dismiss")}
                >
                  <X size={17} />
                </button>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function SpaceRoom({
  id,
  startError,
  compact = false,
}: {
  id: string;
  startError?: string;
  compact?: boolean;
}) {
  const audio = useSpaces(),
    { session } = useApp(),
    navigate = useNavigate();
  const [data, setData] = useState<SpaceDetail | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [panel, setPanel] = useState<"questions" | "people">("questions"),
    [question, setQuestion] = useState(""),
    [pinning, setPinning] = useState(false),
    [pinTitle, setPinTitle] = useState(""),
    [pinPath, setPinPath] = useState(""),
    [copied, setCopied] = useState(false);
  const panelRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2500);
    return () => window.clearTimeout(timer);
  }, [copied]);
  const joined = audio.current?.id === id;
  const s = joined ? audio.current : data;
  function openPanel(next: "questions" | "people") {
    setPanel(next);
    if (compact || window.matchMedia("(max-width: 1000px)").matches) {
      // People and Questions can have different heights. Measure after the switch.
      requestAnimationFrame(() => {
        panelRef.current?.scrollIntoView({
          behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
            ? "auto"
            : "smooth",
          block: "nearest",
        });
      });
    }
  }
  useEffect(() => {
    if (joined) return;
    const abort = new AbortController();
    const load = () =>
      api<SpaceDetail>(`/spaces/${id}`, { signal: abort.signal })
        .then((d) => {
          setData(d);
          setError("");
        })
        .catch((e) => {
          if (!abort.signal.aborted) setError(e.message);
        });
    void load();
    const timer = window.setInterval(load, 5000);
    return () => {
      abort.abort();
      clearInterval(timer);
    };
  }, [id, joined]);
  async function action(path: string, body: unknown = {}) {
    if (busy) return false;
    setBusy(true);
    setError("");
    try {
      await post(`/spaces/${id}${path}`, body);
      if (joined) await audio.refresh();
      else setData(await api<SpaceDetail>(`/spaces/${id}`));
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  function minimize() {
    audio.setDockOpen(false);
    if (!compact) navigate("/network");
  }
  async function copyLink() {
    try {
      await navigator.clipboard.writeText(
        `${window.location.origin}/network/spaces/${id}`,
      );
      setCopied(true);
    } catch {
      setError("Couldn’t copy the link. Open the Space and copy its address.");
    }
  }
  if (!s)
    return (
      <section className="sp-room-page">
        <Link className="sp-back" to="/network/spaces">
          <ArrowLeft size={17} />
          Spaces
        </Link>
        {error ? (
          <p className="sp-error" role="alert">
            {error}
          </p>
        ) : (
          <p className="sp-loading">
            <LoaderCircle size={19} className="sp-spin" />
            Opening Space…
          </p>
        )}
      </section>
    );
  if (s.status === "ended" || s.status === "cancelled")
    return (
      <section className="sp-room-page">
        <Link className="sp-back" to="/network/spaces">
          <ArrowLeft size={17} />
          Spaces
        </Link>
        <div className="sp-ended">
          <span className="sp-empty-symbol">
            <AudioLines size={28} />
          </span>
          <h1>
            {s.status === "cancelled"
              ? "This Space was cancelled."
              : "This Space has ended."}
          </h1>
          <p>{s.title}</p>
          <Link className="sp-button" to="/network/spaces">
            Back to Spaces <ArrowUpRight size={17} />
          </Link>
        </div>
      </section>
    );
  const me = s.me,
    people = s.people.filter((p) => !p.left_at && !p.banned_at),
    stage = people.filter((p) => p.role !== "listener"),
    audience = people.filter((p) => p.role === "listener"),
    requests = audience.filter((p) => p.hand_raised_at && !hasSpeakerInvite(p)),
    invited = hasSpeakerInvite(me),
    onStage = joined && me && me.role !== "listener";
  const host = {
    user_id: s.created_by,
    person: s.host,
    company_name: s.company_name,
    role: "host",
  } as SpaceParticipant;
  const speakers =
    stage.some((p) => p.user_id === s.created_by) ||
    (s.status === "live" && stage.length)
      ? stage
      : [host, ...stage];
  const canModerate = (p: SpaceParticipant) =>
    s.can_manage &&
    s.status === "live" &&
    p.user_id !== s.created_by &&
    p.user_id !== session.user?.id &&
    (s.is_host || p.role !== "cohost");
  const personRow = (p: SpaceParticipant, requested = false) => (
    <RoomPerson
      key={p.user_id}
      person={p}
      manageable={canModerate(p)}
      isHost={s.is_host}
      busy={busy}
      requested={requested}
      onAction={(command) =>
        void action(`/participants/${p.user_id}`, { action: command })
      }
    />
  );
  return (
    <section
      className={`sp-room-page${compact ? " is-compact" : ""}${joined ? " has-live-controls" : ""}`}
      aria-label={compact ? "Space alongside feed" : "Space room"}
    >
      <div className="sp-room-top">
        {!compact && (
          <Link className="sp-back" to="/network/spaces">
            <ArrowLeft size={17} />
            Spaces
          </Link>
        )}
        <span className="sp-pilot">
          <LockKeyhole size={13} />
          Private pilot
        </span>
        <div className="sp-room-top-actions">
          {compact && (
            <Link
              className="sp-icon"
              to={`/network/spaces/${id}`}
              aria-label="Expand Space"
              title="Expand Space"
            >
              <Maximize2 size={18} />
            </Link>
          )}
          {joined && (
            <button
              className="sp-icon"
              onClick={minimize}
              aria-label="Minimize Space"
              title="Minimize — keep listening"
            >
              <ChevronDown size={20} />
            </button>
          )}
        </div>
      </div>
      <div className="sp-room-grid">
        <div className="sp-stage-card">
          <header className="sp-stage-heading">
            <div className="sp-heading-line">
              <h1>{s.title}</h1>
              <div className="sp-heading-actions">
                <button
                  className="sp-icon"
                  onClick={() => void copyLink()}
                  aria-label={copied ? "Space link copied" : "Copy Space link"}
                  title={copied ? "Link copied" : "Copy link"}
                >
                  {copied ? <Check size={18} /> : <Share2 size={18} />}
                </button>
                {s.can_manage && (
                  <button
                    className="sp-icon"
                    aria-label="Pin a Colabb item"
                    title="Pin a project or post"
                    aria-expanded={pinning}
                    onClick={() => {
                      setPinTitle(s.pinned_title);
                      setPinPath(s.pinned_path);
                      setPinning(!pinning);
                    }}
                  >
                    <Pin size={18} />
                  </button>
                )}
              </div>
            </div>
            <p>
              Hosted by{" "}
              <strong>
                {s.host_name} · {s.company_name}
              </strong>
            </p>
            {s.status === "scheduled" && (
              <span className="sp-scheduled">
                <CalendarDays size={15} />
                {when(s.starts_at)}
              </span>
            )}
          </header>
          <div className="sp-stage" aria-label="Speakers">
            {speakers.map((p) => (
              <div key={p.user_id} className="sp-speaker">
                <SpaceAvatar
                  person={p.person}
                  speaking={joined && audio.speaking.includes(p.user_id)}
                  muted={
                    joined &&
                    (p.user_id === session.user?.id
                      ? audio.muted
                      : audio.mutedPeople.includes(p.user_id))
                  }
                />
                <strong>
                  {p.person.name}
                  {p.user_id === session.user?.id && <span> (you)</span>}
                </strong>
                <small>{p.company_name}</small>
                <span className="sp-role">
                  {p.role === "host"
                    ? "Host"
                    : p.role === "cohost"
                      ? "Co-host"
                      : "Speaker"}
                </span>
              </div>
            ))}
          </div>
          {pinning && (
            <form
              className="sp-pin-form"
              onSubmit={async (e) => {
                e.preventDefault();
                let path = pinPath.trim();
                try {
                  const url = new URL(path, window.location.origin);
                  if (url.origin === window.location.origin)
                    path = url.pathname;
                } catch {}
                if (await action("/pin", { title: pinTitle, path }))
                  setPinning(false);
              }}
            >
              <label>
                Title
                <input
                  aria-label="Pinned item title"
                  maxLength={100}
                  required
                  value={pinTitle}
                  onChange={(e) => setPinTitle(e.target.value)}
                />
              </label>
              <label>
                Colabb link
                <input
                  aria-label="Colabb link to pin"
                  placeholder="Paste a project or post link"
                  required
                  value={pinPath}
                  onChange={(e) => setPinPath(e.target.value)}
                />
              </label>
              <div>
                <button
                  type="button"
                  className="sp-text"
                  onClick={() => setPinning(false)}
                >
                  Cancel
                </button>
                {s.pinned_path && (
                  <button
                    type="button"
                    className="sp-text"
                    disabled={busy}
                    onClick={async () => {
                      if (await action("/pin", { title: "", path: "" }))
                        setPinning(false);
                    }}
                  >
                    Remove pin
                  </button>
                )}
                <button
                  className="sp-button sp-primary sp-small"
                  disabled={busy}
                >
                  Pin for everyone
                </button>
              </div>
            </form>
          )}
          {s.pinned_path && (
            <Link to={s.pinned_path} className="sp-pinned">
              <span className="sp-pin-thumbnail">
                <Pin size={22} />
              </span>
              <span>
                <small>
                  <Pin size={12} />
                  Pinned in this Space
                </small>
                <strong>{s.pinned_title}</strong>
              </span>
              <ChevronRight size={18} />
            </Link>
          )}
          <div className="sp-audience">
            <div className="sp-section-label">
              <span>
                <Users size={17} />
                {audience.length} listening
              </span>
              <button
                className="sp-icon"
                onClick={() => openPanel("people")}
                aria-label={s.can_manage ? "Invite to speak" : "See everyone"}
                title={s.can_manage ? "Invite to speak" : "See everyone"}
              >
                {s.can_manage ? (
                  <span className="sp-invite-symbol">
                    <Mic size={18} />
                    <Plus size={10} />
                  </span>
                ) : (
                  <ChevronRight size={17} />
                )}
              </button>
            </div>
            {audience.length > 0 ? (
              <div className="sp-listener-faces">
                {audience.slice(0, compact ? 5 : 12).map((p) => (
                  <button
                    key={p.user_id}
                    title={`${p.person.name} · ${p.company_name}`}
                    onClick={() => openPanel("people")}
                  >
                    <SpaceAvatar small person={p.person} />
                    <strong>{p.person.name}</strong>
                    <small>{p.company_name}</small>
                  </button>
                ))}
                {audience.length > (compact ? 5 : 12) && (
                  <button
                    className="sp-more-listeners"
                    onClick={() => openPanel("people")}
                  >
                    +{audience.length - (compact ? 5 : 12)}
                  </button>
                )}
              </div>
            ) : (
              <p className="sp-audience-empty">
                {s.status === "scheduled"
                  ? "People can join when you go live."
                  : "The conversation is open. Invite someone in."}
              </p>
            )}
          </div>
        </div>
        <aside className="sp-panel" id="sp-room-panel" ref={panelRef}>
          {s.can_manage && requests.length > 0 && (
            <section
              className="sp-request-queue"
              aria-label="Requests to speak"
            >
              <button
                className="sp-request-heading"
                aria-label={`${requests.length} ${requests.length === 1 ? "person wants" : "people want"} to speak`}
                onClick={() => setPanel("people")}
              >
                <Hand size={18} />
                <strong>Requests</strong>
                <span>{requests.length}</span>
              </button>
              {requests.map((p) => personRow(p, true))}
            </section>
          )}
          <div className="sp-panel-tabs">
            <button
              aria-label="Questions"
              aria-pressed={panel === "questions"}
              onClick={() => openPanel("questions")}
            >
              <MessageCircle size={18} />
              Questions <span>{s.questions.length}</span>
            </button>
            <button
              aria-label="People"
              aria-pressed={panel === "people"}
              onClick={() => openPanel("people")}
            >
              <Users size={18} />
              People <span>{people.length}</span>
            </button>
          </div>
          {panel === "questions" ? (
            <>
              <div className="sp-question-list">
                {s.questions.length ? (
                  s.questions.map((q) => (
                    <article key={q.id} className="sp-question">
                      <div>
                        <SpaceAvatar small person={q.person} />
                        <span>
                          <strong>{q.person.name}</strong>
                          <small>{q.company_name}</small>
                        </span>
                      </div>
                      <p>{q.body}</p>
                      <div className="sp-question-actions">
                        {q.answered_at ? (
                          <span className="sp-answered">
                            <CheckCircle2 size={15} />
                            Answered
                          </span>
                        ) : (
                          s.can_manage && (
                            <button
                              className="sp-icon"
                              aria-label={`Mark question by ${q.person.name} answered`}
                              title="Mark answered"
                              disabled={busy}
                              onClick={() =>
                                void action(`/questions/${q.id}`, {
                                  action: "answer",
                                })
                              }
                            >
                              <CheckCircle2 size={18} />
                            </button>
                          )
                        )}
                        {s.can_manage && (
                          <button
                            className="sp-icon"
                            aria-label={`Remove question by ${q.person.name}`}
                            title="Remove question"
                            disabled={busy}
                            onClick={() =>
                              void action(`/questions/${q.id}`, {
                                action: "remove",
                              })
                            }
                          >
                            <X size={16} />
                          </button>
                        )}
                      </div>
                    </article>
                  ))
                ) : (
                  <div className="sp-panel-empty">
                    <MessageCircle size={22} />
                    <p>Ask the speakers a question.</p>
                  </div>
                )}
              </div>
              {joined && s.status === "live" ? (
                <form
                  className="sp-question-compose"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (await action("/questions", { body: question }))
                      setQuestion("");
                  }}
                >
                  <textarea
                    aria-label="Ask the speakers a question"
                    placeholder="Ask a question…"
                    rows={1}
                    maxLength={600}
                    value={question}
                    onChange={(e) => setQuestion(e.target.value)}
                  />
                  <button
                    aria-label="Send question"
                    disabled={busy || !question.trim()}
                  >
                    <Send size={18} />
                  </button>
                </form>
              ) : (
                <p className="sp-question-hint">
                  {s.status === "live"
                    ? "Listen in to ask a question."
                    : "Questions open when the Space starts."}
                </p>
              )}
            </>
          ) : (
            <div className="sp-people-list">
              {people
                .filter((p) => !s.can_manage || !requests.includes(p))
                .map((p) => personRow(p))}
              {!people.length && (
                <p className="sp-question-hint">No one has joined yet.</p>
              )}
            </div>
          )}
        </aside>
        <footer className="sp-controls">
          {(error || audio.error || startError) && (
            <p className="sp-error" role="alert">
              {error || audio.error || startError}
            </p>
          )}
          {joined && invited && me?.role === "listener" && (
            <div className="sp-mic-invite" role="status">
              <Mic size={19} />
              <div>
                <strong>You’re invited to speak.</strong>
                <small>Your microphone stays off until you unmute.</small>
              </div>
              <button
                className="sp-icon"
                disabled={busy}
                onClick={() => void action("/decline-mic")}
                aria-label="Decline invitation to speak"
                title="Not now"
              >
                <X size={18} />
              </button>
              <button
                className="sp-button sp-primary sp-accept-invite"
                disabled={busy}
                onClick={() => void action("/accept-mic")}
                aria-label="Accept invitation to speak"
                title="Accept invitation"
              >
                <Check size={20} />
              </button>
            </div>
          )}
          <div className="sp-control-row">
            {s.status === "scheduled" ? (
              s.is_host ? (
                <button
                  className="sp-button sp-primary"
                  disabled={busy || audio.connecting}
                  onClick={async () => {
                    if (audio.current?.is_host && audio.current.id !== id) {
                      audio.requestExit(audio.current);
                      return;
                    }
                    if (await action("/start")) await audio.join(id);
                  }}
                >
                  <AudioLines size={19} />
                  Start Space
                </button>
              ) : (
                <button
                  className="sp-button"
                  disabled={busy}
                  onClick={() =>
                    void action("/reminder", { enabled: !s.reminded })
                  }
                >
                  {s.reminded ? (
                    <Check size={18} />
                  ) : (
                    <CalendarDays size={18} />
                  )}{" "}
                  {s.reminded ? "Reminder set" : "Remind me"}
                </button>
              )
            ) : !joined ? (
              <button
                className="sp-button sp-primary"
                disabled={audio.connecting}
                onClick={() => void audio.join(id)}
              >
                {audio.connecting ? (
                  <LoaderCircle size={18} className="sp-spin" />
                ) : (
                  <Headphones size={18} />
                )}{" "}
                {audio.connecting ? "Connecting…" : "Listen in"}
              </button>
            ) : (
              <>
                {onStage ? (
                  <MicrophoneButton
                    muted={audio.muted}
                    busy={audio.micBusy}
                    onToggle={() => void audio.toggleMic()}
                  />
                ) : !invited ? (
                  <button
                    className={`sp-speaking-control sp-request-button${me?.hand_raised_at ? " is-requested" : ""}`}
                    disabled={busy}
                    aria-label={
                      me?.hand_raised_at
                        ? "Cancel request to speak"
                        : "Request to speak"
                    }
                    aria-pressed={!!me?.hand_raised_at}
                    title={
                      me?.hand_raised_at
                        ? "Cancel request to speak"
                        : "Request to speak"
                    }
                    onClick={() =>
                      void action("/hand", { raised: !me?.hand_raised_at })
                    }
                  >
                    <Hand size={19} />
                    <span className="sp-speaking-status">
                      {me?.hand_raised_at
                        ? "Cancel request"
                        : "Request to speak"}
                    </span>
                  </button>
                ) : (
                  <span className="sp-speaking-control">
                    <Headphones size={18} />
                    <span className="sp-speaking-status">Listening</span>
                  </span>
                )}
                <button
                  className="sp-icon sp-control-people"
                  onClick={() =>
                    openPanel(s.can_manage ? "people" : "questions")
                  }
                  aria-label={
                    s.can_manage ? "Open people and requests" : "Open questions"
                  }
                  title={s.can_manage ? "People and requests" : "Questions"}
                >
                  {s.can_manage ? (
                    <Users size={20} />
                  ) : (
                    <MessageCircle size={20} />
                  )}{" "}
                  {s.can_manage && requests.length > 0 && (
                    <span className="sp-count">{requests.length}</span>
                  )}
                </button>
                <button
                  className="sp-icon sp-sound"
                  onClick={() => void audio.toggleSound()}
                  aria-pressed={audio.soundMuted}
                  aria-label={
                    audio.audioBlocked
                      ? "Enable Space audio"
                      : audio.soundMuted
                        ? "Unmute Space audio"
                        : "Mute Space audio"
                  }
                  title={
                    audio.audioBlocked
                      ? "Enable sound"
                      : audio.soundMuted
                        ? "Unmute sound"
                        : "Mute sound"
                  }
                >
                  {audio.soundMuted ? (
                    <VolumeX size={20} />
                  ) : (
                    <Volume2 size={20} />
                  )}
                </button>
              </>
            )}
            {s.is_host ? (
              <button
                className="sp-exit-action sp-end-action"
                aria-label={
                  s.status === "scheduled"
                    ? "Cancel Space"
                    : "End Space for everyone"
                }
                title={
                  s.status === "scheduled"
                    ? "Cancel Space"
                    : "End or leave Space"
                }
                onClick={() => audio.requestExit(s)}
              >
                <Square size={16} />
                <span>{s.status === "scheduled" ? "Cancel" : "End"}</span>
              </button>
            ) : (
              joined && (
                <button
                  className="sp-exit-action"
                  onClick={() => audio.requestExit(s)}
                  aria-label="Leave Space"
                  title="Leave Space"
                >
                  <LogOut size={20} />
                  <span>Leave</span>
                </button>
              )
            )}
          </div>
        </footer>
      </div>
    </section>
  );
}

export function SpacesCompanion() {
  const audio = useSpaces();
  const visible = Boolean(audio.current && audio.dockOpen);
  useEffect(() => {
    audio.setCompanionVisible(visible);
    return () => audio.setCompanionVisible(false);
  }, [visible, audio.setCompanionVisible]);
  if (!audio.current || !audio.dockOpen) return null;
  return (
    <div className="sp-companion">
      <SpaceRoom id={audio.current.id} compact />
    </div>
  );
}
