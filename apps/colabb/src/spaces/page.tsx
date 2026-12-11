import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  AudioLines,
  ArrowLeft,
  ArrowUpRight,
  CalendarDays,
  Check,
  ChevronDown,
  Headphones,
  Hand,
  LoaderCircle,
  LogOut,
  MessageCircle,
  Mic,
  MoreHorizontal,
  Pin,
  Plus,
  Send,
  ShieldCheck,
  Users,
  Volume2,
  X,
} from "lucide-react";
import { useApp } from "../context";
import { api, post } from "../api";
import { useSpaces } from "./context";
import { MicrophoneButton } from "./microphone-button";
import type {
  SpaceDetail,
  SpacePerson,
  SpaceSummary,
  SpaceParticipant,
} from "./types";

export function SpaceAvatar({
  person,
  speaking = false,
  small = false,
}: {
  person: SpacePerson;
  speaking?: boolean;
  small?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  return (
    <span
      className={`sp-face${speaking ? " is-speaking" : ""}${small ? " is-small" : ""}`}
    >
      {person.avatar_url && !failed ? (
        <img src={person.avatar_url} alt="" onError={() => setFailed(true)} />
      ) : (
        <span>
          {person.name
            .split(" ")
            .map((s) => s[0])
            .slice(0, 2)
            .join("")
            .toUpperCase()}
        </span>
      )}
      {speaking && (
        <span className="sp-voice" aria-label="Speaking">
          <i />
          <i />
          <i />
        </span>
      )}
    </span>
  );
}
const when = (date: string) =>
  new Date(date).toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
function SpaceCard({ space }: { space: SpaceSummary }) {
  return (
    <Link className="sp-card" to={`/network/spaces/${space.id}`}>
      <div className="sp-card-status">
        {space.status === "live" ? (
          <span className="sp-live">
            <AudioLines size={14} />
            LIVE
          </span>
        ) : (
          <span className="sp-scheduled">
            <CalendarDays size={15} />
            {when(space.starts_at)}
          </span>
        )}
        <ArrowUpRight size={19} />
      </div>
      <h3>{space.title}</h3>
      <div className="sp-card-host">
        <SpaceAvatar small person={space.host} />
        <span>
          <strong>{space.host_name}</strong>
          <small>{space.company_name}</small>
        </span>
      </div>
      <div className="sp-card-bottom">
        <span>
          {space.status === "live" ? (
            <>
              <Headphones size={15} />
              {space.participant_count} listening
            </>
          ) : (
            <>Scheduled conversation</>
          )}
        </span>
        <strong>
          {space.status === "live" ? "Listen in" : "View Space"}{" "}
          <ArrowUpRight size={15} />
        </strong>
      </div>
    </Link>
  );
}
export function SpacesFeedStrip() {
  const { enabled } = useSpaces();
  const [items, setItems] = useState<SpaceSummary[]>([]);
  useEffect(() => {
    if (!enabled) {
      setItems([]);
      return;
    }
    const abort = new AbortController();
    const load = () =>
      api<{ items: SpaceSummary[] }>("/spaces", { signal: abort.signal })
        .then((d) =>
          setItems(d.items.filter((s) => s.status === "live").slice(0, 2)),
        )
        .catch(() => {});
    void load();
    const timer = setInterval(load, 20000);
    return () => {
      abort.abort();
      clearInterval(timer);
    };
  }, [enabled]);
  if (!enabled || !items.length) return null;
  return (
    <section className="sp-feed-strip" aria-label="Live Spaces">
      <div className="sp-section-label">
        <strong>
          <AudioLines size={17} />
          Live now
        </strong>
        <Link to="/network/spaces">
          All Spaces <ArrowUpRight size={15} />
        </Link>
      </div>
      <div className="sp-feed-cards">
        {items.map((s) => (
          <SpaceCard key={s.id} space={s} />
        ))}
      </div>
    </section>
  );
}
function CreateSpace({
  close,
  created,
}: {
  close: () => void;
  created: (id: string, now: boolean) => void;
}) {
  const { session, company } = useApp();
  const [scheduled, setScheduled] = useState(false),
    [title, setTitle] = useState(""),
    [date, setDate] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const s = await post<{ id: string }>("/spaces", {
        title,
        ...(scheduled ? { starts_at: new Date(date).toISOString() } : {}),
      });
      created(s.id, !scheduled);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <form className="sp-create" onSubmit={submit}>
      <div className="sp-section-label">
        <h2>Bring a conversation to life.</h2>
        <button
          type="button"
          className="sp-icon"
          onClick={close}
          aria-label="Close new Space"
        >
          <X size={20} />
        </button>
      </div>
      <p className="sp-byline">
        Hosted by {session.user?.name} · {company?.name}
      </p>
      <label htmlFor="space-title">What are we talking about?</label>
      <input
        id="space-title"
        autoFocus
        placeholder="e.g. What’s next for commercial solar?"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        minLength={3}
        maxLength={120}
        required
      />
      <div className="sp-segment" aria-label="When to start">
        <button
          type="button"
          aria-pressed={!scheduled}
          onClick={() => setScheduled(false)}
        >
          <AudioLines size={17} />
          Start now
        </button>
        <button
          type="button"
          aria-pressed={scheduled}
          onClick={() => setScheduled(true)}
        >
          <CalendarDays size={17} />
          Schedule
        </button>
      </div>
      {scheduled && (
        <label className="sp-date-label">
          Date and time <span>(your local time)</span>
          <input
            aria-label="Date and time"
            type="datetime-local"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            required
          />
        </label>
      )}
      <div className="sp-private-note">
        <ShieldCheck size={16} />
        Only Sunhub and Colabb members can join this pilot.
      </div>
      {error && (
        <p role="alert" className="sp-error">
          {error}
        </p>
      )}
      <div className="sp-create-actions">
        <button type="button" className="sp-button" onClick={close}>
          Cancel
        </button>
        <button
          className="sp-button sp-primary"
          disabled={busy || title.trim().length < 3}
        >
          {busy ? (
            <LoaderCircle size={18} className="sp-spin" />
          ) : scheduled ? (
            <CalendarDays size={18} />
          ) : (
            <AudioLines size={18} />
          )}{" "}
          {scheduled ? "Schedule Space" : "Start Space"}
        </button>
      </div>
    </form>
  );
}
export function SpacesPage({ id }: { id?: string }) {
  const spaces = useSpaces(),
    navigate = useNavigate();
  const [items, setItems] = useState<SpaceSummary[]>([]),
    [canHost, setCanHost] = useState(false),
    [ready, setReady] = useState(false),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [create, setCreate] = useState(false);
  useEffect(() => {
    if (!spaces.enabled) return;
    const abort = new AbortController();
    const load = () =>
      api<{ items: SpaceSummary[]; can_host: boolean; audio_ready: boolean }>(
        "/spaces",
        { signal: abort.signal },
      )
        .then((d) => {
          setItems(d.items);
          setCanHost(d.can_host);
          setReady(d.audio_ready);
          setLoading(false);
        })
        .catch((e) => {
          if (!abort.signal.aborted) {
            setError(e.message);
            setLoading(false);
          }
        });
    void load();
    const timer = setInterval(load, 15000);
    return () => {
      abort.abort();
      clearInterval(timer);
    };
  }, [spaces.enabled, id]);
  if (spaces.checking)
    return (
      <p className="sp-loading">
        <LoaderCircle size={19} className="sp-spin" />
        Opening Spaces…
      </p>
    );
  if (!spaces.enabled)
    return (
      <section className="sp-unavailable">
        <Headphones size={30} />
        <h1>Spaces is in a private pilot.</h1>
        <p>It isn’t available for this account.</p>
        <Link to="/network" className="sp-button">
          Back to the feed
        </Link>
      </section>
    );
  if (id) return <SpaceRoom key={id} id={id} startError={error} />;
  return (
    <section className="sp-page">
      <header className="sp-page-header">
        <div>
          <span className="sp-eyebrow">
            <AudioLines size={16} />
            SPACES <span>PRIVATE PILOT</span>
          </span>
          <h1>
            A good conversation
            <br />
            starts here.
          </h1>
          <p>Listen, share what you know, and meet the people in solar.</p>
        </div>
        {canHost && !create && (
          <button
            className="sp-button sp-primary"
            onClick={() => setCreate(true)}
          >
            <Plus size={18} />
            Start a Space
          </button>
        )}
      </header>
      {create && (
        <CreateSpace
          close={() => setCreate(false)}
          created={async (spaceId, now) => {
            setCreate(false);
            navigate(`/network/spaces/${spaceId}`);
            if (now) {
              try {
                await post(`/spaces/${spaceId}/start`);
                await spaces.join(spaceId);
              } catch (e) {
                setError((e as Error).message);
              }
            }
          }}
        />
      )}
      {error && (
        <p className="sp-error" role="alert">
          {error}
        </p>
      )}
      {loading ? (
        <p className="sp-loading">
          <LoaderCircle size={19} className="sp-spin" />
          Finding conversations…
        </p>
      ) : (
        <>
          {items.filter((s) => s.status === "live").length > 0 && (
            <section className="sp-directory-section">
              <h2>
                <span className="sp-live-dot" />
                Happening now
              </h2>
              <div className="sp-card-grid">
                {items
                  .filter((s) => s.status === "live")
                  .map((s) => (
                    <SpaceCard key={s.id} space={s} />
                  ))}
              </div>
            </section>
          )}
          {items.filter((s) => s.status === "scheduled").length > 0 && (
            <section className="sp-directory-section">
              <h2>Coming up</h2>
              <div className="sp-card-grid">
                {items
                  .filter((s) => s.status === "scheduled")
                  .map((s) => (
                    <SpaceCard key={s.id} space={s} />
                  ))}
              </div>
            </section>
          )}
          {!items.length && (
            <div className="sp-empty">
              <span className="sp-empty-symbol">
                <AudioLines size={34} />
              </span>
              <h2>Make room for a conversation.</h2>
              <p>
                {canHost
                  ? "Start with a question, a project, or something worth sharing."
                  : "Conversations from your pilot companies will appear here."}
              </p>
              {canHost && !create && (
                <button className="sp-button" onClick={() => setCreate(true)}>
                  <Plus size={17} />
                  Host the first Space
                </button>
              )}
            </div>
          )}
          {!ready && (
            <p className="sp-private-note">
              <ShieldCheck size={16} />
              Scheduling is ready. Live audio is being connected.
            </p>
          )}
        </>
      )}
    </section>
  );
}
const hasSpeakerInvite = (person: SpaceParticipant | null) =>
  !!person?.invited_at &&
  Date.now() - new Date(person.invited_at).getTime() < 120000;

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
          <details className="sp-person-menu" ref={menu}>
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

function SpaceRoom({ id, startError }: { id: string; startError?: string }) {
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
    [ending, setEnding] = useState(false);
  const joined = audio.current?.id === id;
  const s = joined ? audio.current : data;
  function openPeople() {
    setPanel("people");
    if (window.matchMedia("(max-width: 980px)").matches)
      document
        .getElementById("sp-room-panel")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  async function refresh() {
    const d = await api<SpaceDetail>("/spaces/" + id);
    setData(d);
    if (joined) await audio.refresh();
  }
  useEffect(() => {
    let alive = true;
    const load = () =>
      api<SpaceDetail>("/spaces/" + id)
        .then((d) => {
          if (alive) {
            setData(d);
            setError("");
          }
        })
        .catch((e) => {
          if (alive) setError(e.message);
        });
    void load();
    const timer = setInterval(load, 5000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [id]);
  async function action(path: string, body: unknown = {}) {
    setBusy(true);
    setError("");
    try {
      await post("/spaces/" + id + path, body);
      await refresh();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function start() {
    if (await action("/start")) await audio.join(id);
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
  const me = s.me,
    people = s.people.filter((p) => !p.left_at && !p.banned_at),
    stage = people.filter((p) => p.role !== "listener"),
    audience = people.filter((p) => p.role === "listener"),
    requests = audience.filter((p) => p.hand_raised_at && !hasSpeakerInvite(p)),
    invited = hasSpeakerInvite(me),
    onStage = joined && me && me.role !== "listener";
  const hostOnStage = stage.some((p) => p.user_id === s.created_by);
  const host = {
    user_id: s.created_by,
    person: s.host,
    company_name: s.company_name,
    role: "host",
  } as SpaceParticipant;
  async function moderate(p: SpaceParticipant, command: string) {
    await action("/participants/" + p.user_id, { action: command });
  }
  return (
    <section
      className={`sp-room-page${joined && s.status === "live" ? " has-live-controls" : ""}`}
    >
      <div className="sp-room-top">
        <Link className="sp-back" to="/network/spaces">
          <ArrowLeft size={17} />
          Spaces
        </Link>
        <span className="sp-pilot">
          <ShieldCheck size={14} />
          Private pilot
        </span>
        <button
          className="sp-button sp-small"
          onClick={() => {
            void navigator.clipboard
              .writeText(window.location.href)
              .then(() => {
                setError("Link copied. Only pilot members can join.");
              })
              .catch(() => setError("Copy the link from your address bar."));
          }}
        >
          Copy link
        </button>
      </div>
      <div className="sp-room-grid">
        <div className="sp-stage-card">
          <header className="sp-stage-heading">
            <span className={s.status === "live" ? "sp-live" : "sp-scheduled"}>
              {s.status === "live" ? (
                <>
                  <AudioLines size={15} />
                  LIVE AUDIO
                </>
              ) : s.status === "scheduled" ? (
                <>
                  <CalendarDays size={15} />
                  {when(s.starts_at)}
                </>
              ) : (
                <>CONVERSATION ENDED</>
              )}
            </span>
            <h1>{s.title}</h1>
            <p>
              Hosted by <strong>{s.company_name}</strong>
            </p>
          </header>
          <div className="sp-stage" aria-label="Speakers">
            {(hostOnStage ? stage : [host, ...stage]).map((p) => (
              <div key={p.user_id} className="sp-speaker">
                <SpaceAvatar
                  person={p.person}
                  speaking={audio.speaking.includes(p.user_id)}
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
          {s.pinned_path && (
            <Link to={s.pinned_path} className="sp-pinned">
              <Pin size={18} />
              <span>
                <small>IN THIS CONVERSATION</small>
                <strong>{s.pinned_title}</strong>
              </span>
              <ArrowUpRight size={18} />
            </Link>
          )}
          <div className="sp-audience">
            <div className="sp-section-label">
              <span>
                <Headphones size={16} />
                {audience.length} listening
              </span>
              <button
                onClick={openPeople}
                className={
                  s.can_manage && s.status === "live"
                    ? "sp-audience-invite"
                    : ""
                }
                aria-label={
                  s.can_manage && s.status === "live"
                    ? "Invite to speak"
                    : "See everyone"
                }
                title={
                  s.can_manage && s.status === "live"
                    ? "Invite to speak"
                    : "See everyone"
                }
              >
                {s.can_manage && s.status === "live" ? (
                  <span className="sp-invite-symbol">
                    <Mic size={19} />
                    <Plus size={11} />
                  </span>
                ) : (
                  <>
                    See everyone <ChevronDown size={15} />
                  </>
                )}
              </button>
            </div>
            {audience.length > 0 && (
              <div className="sp-listener-faces">
                {audience.slice(0, 12).map((p) => (
                  <span
                    key={p.user_id}
                    title={`${p.person.name} · ${p.company_name}`}
                  >
                    <SpaceAvatar small person={p.person} />
                  </span>
                ))}
                {audience.length > 12 && (
                  <span className="sp-more-listeners">
                    +{audience.length - 12}
                  </span>
                )}
              </div>
            )}
          </div>
          {s.can_manage && requests.length > 0 && (
            <button className="sp-request-notice" onClick={openPeople}>
              <Hand size={17} />
              {requests.length}{" "}
              {requests.length === 1 ? "person wants" : "people want"} to speak{" "}
              <ArrowUpRight size={17} />
            </button>
          )}
          {(error ||
            audio.error ||
            (s.status === "scheduled" && startError)) && (
            <p className="sp-error" role="status">
              {error || audio.error || startError}
            </p>
          )}
          <footer className="sp-controls">
            {joined && invited && me?.role === "listener" && (
              <div className="sp-mic-invite" role="status">
                <Mic size={18} />
                <div>
                  <strong>You’re invited to speak.</strong>
                  <small>
                    Join with your mic off. Unmute when you’re ready.
                  </small>
                </div>
                <button
                  disabled={busy}
                  className="sp-button sp-primary sp-accept-invite"
                  onClick={() => void action("/accept-mic")}
                  aria-label="Accept invitation to speak"
                  title="Accept invitation to speak"
                >
                  <Check size={20} />
                </button>
              </div>
            )}
            {s.status === "scheduled" ? (
              <>
                {s.is_host ? (
                  <button
                    className="sp-button sp-primary"
                    disabled={busy || audio.connecting}
                    onClick={() => void start()}
                  >
                    <AudioLines size={18} />
                    Start Space
                  </button>
                ) : (
                  <button
                    className="sp-button sp-primary"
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
                )}
              </>
            ) : s.status === "live" ? (
              !joined ? (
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
                  <div className="sp-speaking-control">
                    <span
                      className={`sp-speaking-status${onStage && !audio.muted ? " is-live" : ""}`}
                      role="status"
                    >
                      {onStage ? (
                        <>
                          <span className="sp-mic-status-dot" />
                          {audio.muted ? "Mic off" : "Mic live"}
                        </>
                      ) : me?.hand_raised_at && !invited ? (
                        <>
                          <Check size={13} />
                          Request sent
                        </>
                      ) : (
                        <>
                          <Headphones size={13} />
                          Listening
                        </>
                      )}
                    </span>
                    {onStage ? (
                      <MicrophoneButton
                        muted={audio.muted}
                        busy={audio.micBusy}
                        onToggle={() => void audio.toggleMic()}
                      />
                    ) : !invited ? (
                      <button
                        className={`sp-icon sp-request-button${me?.hand_raised_at ? " is-requested" : ""}`}
                        disabled={busy}
                        onClick={() =>
                          void action("/hand", { raised: !me?.hand_raised_at })
                        }
                        aria-label={
                          me?.hand_raised_at
                            ? "Cancel request to speak"
                            : "Request to speak"
                        }
                        title={
                          me?.hand_raised_at
                            ? "Cancel request to speak"
                            : "Request to speak"
                        }
                      >
                        <Hand size={22} />
                        {me?.hand_raised_at && (
                          <Check size={11} className="sp-control-check" />
                        )}
                      </button>
                    ) : null}
                  </div>
                  {audio.audioBlocked && (
                    <button
                      className="sp-button"
                      onClick={() => void audio.enableAudio()}
                    >
                      <Volume2 size={19} />
                      Enable sound
                    </button>
                  )}
                  <button
                    className="sp-mobile-questions sp-icon"
                    onClick={() => {
                      setPanel("questions");
                      document.getElementById("sp-room-panel")?.scrollIntoView({
                        behavior: "smooth",
                        block: "start",
                      });
                    }}
                    aria-label="Open questions"
                  >
                    <MessageCircle size={21} />
                  </button>
                  <button
                    className="sp-leave"
                    onClick={() => void audio.leave()}
                    aria-label="Leave Space"
                    title="Leave Space"
                  >
                    <LogOut size={21} />
                  </button>
                </>
              )
            ) : (
              <Link className="sp-button" to="/network/spaces">
                Find another conversation <ArrowUpRight size={17} />
              </Link>
            )}
          </footer>
          {s.is_host && ["scheduled", "live"].includes(s.status) && (
            <div className="sp-host-footer">
              {ending ? (
                <>
                  <span>
                    {s.status === "live"
                      ? "End for everyone?"
                      : "Cancel this Space?"}
                  </span>
                  <button
                    className="sp-danger"
                    disabled={busy}
                    onClick={async () => {
                      if (await action("/end")) {
                        if (joined) await audio.leave();
                        setEnding(false);
                      }
                    }}
                  >
                    Yes, {s.status === "live" ? "end" : "cancel"}
                  </button>
                  <button onClick={() => setEnding(false)}>Keep it</button>
                </>
              ) : (
                <button onClick={() => setEnding(true)}>
                  {s.status === "live"
                    ? "End Space for everyone"
                    : "Cancel Space"}
                </button>
              )}
            </div>
          )}
        </div>
        <aside className="sp-panel" id="sp-room-panel">
          <div className="sp-panel-tabs">
            <button
              aria-pressed={panel === "questions"}
              onClick={() => setPanel("questions")}
            >
              <MessageCircle size={17} />
              Questions{" "}
              {s.questions.length > 0 && <span>{s.questions.length}</span>}
            </button>
            <button
              aria-pressed={panel === "people"}
              onClick={() => setPanel("people")}
            >
              <Users size={17} />
              People
              {s.can_manage && requests.length > 0 && (
                <span>{requests.length}</span>
              )}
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
                      {q.answered_at ? (
                        <span className="sp-answered">
                          <Check size={14} />
                          Answered
                        </span>
                      ) : (
                        s.can_manage && (
                          <button
                            disabled={busy}
                            onClick={() =>
                              void action("/questions/" + q.id, {
                                action: "answer",
                              })
                            }
                          >
                            Mark answered
                          </button>
                        )
                      )}
                      {s.can_manage && (
                        <button
                          className="sp-question-remove"
                          aria-label={`Remove question by ${q.person.name}`}
                          disabled={busy}
                          onClick={() =>
                            void action("/questions/" + q.id, {
                              action: "remove",
                            })
                          }
                        >
                          <X size={14} />
                        </button>
                      )}
                    </article>
                  ))
                ) : (
                  <div className="sp-panel-empty">
                    <MessageCircle size={26} />
                    <strong>What would you like to ask?</strong>
                    <p>Questions for the speakers appear here.</p>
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
                    placeholder="Ask the speakers…"
                    rows={2}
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
              {s.can_manage && requests.length > 0 && (
                <>
                  <h3>Requests to speak</h3>
                  {requests.map((p) => (
                    <RoomPerson
                      key={p.user_id}
                      person={p}
                      manageable
                      isHost={s.is_host}
                      busy={busy}
                      requested
                      onAction={(command) => void moderate(p, command)}
                    />
                  ))}
                </>
              )}
              <h3>In the room · {people.length}</h3>
              {people
                .filter((p) => !s.can_manage || !requests.includes(p))
                .map((p) => (
                  <RoomPerson
                    key={p.user_id}
                    person={p}
                    manageable={
                      s.status === "live" &&
                      s.can_manage &&
                      p.user_id !== s.created_by &&
                      p.user_id !== session.user?.id
                    }
                    isHost={s.is_host}
                    busy={busy}
                    requested={false}
                    onAction={(command) => void moderate(p, command)}
                  />
                ))}
              {s.can_manage && (
                <div className="sp-pin-tools">
                  <button
                    className="sp-button"
                    onClick={() => setPinning(!pinning)}
                  >
                    <Pin size={16} />
                    {s.pinned_path ? "Change pinned item" : "Pin a Colabb link"}
                  </button>
                  {pinning && (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        let path = pinPath.trim();
                        try {
                          if (path.startsWith(window.location.origin))
                            path = new URL(path).pathname;
                        } catch {}
                        if (await action("/pin", { title: pinTitle, path }))
                          setPinning(false);
                      }}
                    >
                      <input
                        aria-label="Pinned item title"
                        placeholder="A short title"
                        maxLength={100}
                        required
                        value={pinTitle}
                        onChange={(e) => setPinTitle(e.target.value)}
                      />
                      <input
                        aria-label="Colabb link to pin"
                        placeholder="Paste a Colabb project or post link"
                        required
                        value={pinPath}
                        onChange={(e) => setPinPath(e.target.value)}
                      />
                      <button
                        className="sp-button sp-primary sp-small"
                        disabled={busy}
                      >
                        Pin for everyone
                      </button>
                    </form>
                  )}
                  {s.pinned_path && (
                    <button
                      className="sp-text"
                      disabled={busy}
                      onClick={() =>
                        void action("/pin", { title: "", path: "" })
                      }
                    >
                      Remove pin
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </aside>
      </div>
    </section>
  );
}
