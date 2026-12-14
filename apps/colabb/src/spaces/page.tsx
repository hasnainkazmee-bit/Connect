import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  AudioLines,
  ArrowRight,
  ArrowUpRight,
  Bell,
  BellRing,
  CalendarDays,
  Check,
  ChevronRight,
  Headphones,
  LoaderCircle,
  LockKeyhole,
  Plus,
  ShieldCheck,
  X,
} from "lucide-react";
import { useApp } from "../context";
import { api, post } from "../api";
import { useSpaces } from "./context";
import { SpaceAvatar, when } from "./shared";
import { SpaceRoom } from "./room";
import type { SpaceSummary } from "./types";

function SpeakerFaces({ space }: { space: SpaceSummary }) {
  const speakers = space.speakers?.length ? space.speakers : [space.host];
  return (
    <div className="sp-card-faces" aria-label="Speakers">
      {speakers.slice(0, 3).map((p) => (
        <span key={p.id} title={p.name}>
          <SpaceAvatar person={p} small />
        </span>
      ))}
    </div>
  );
}
function SpaceCard({ space }: { space: SpaceSummary }) {
  return (
    <Link className="sp-card" to={`/network/spaces/${space.id}`}>
      <span className="sp-live">
        <AudioLines size={17} />
        Live
      </span>
      <h3>{space.title}</h3>
      <p className="sp-card-byline">
        {space.host_name} · {space.company_name}
      </p>
      <SpeakerFaces space={space} />
      <div className="sp-card-bottom">
        <span>
          <Headphones size={16} />
          {space.participant_count} in the room
        </span>
        <strong>
          Listen in <ArrowRight size={16} />
        </strong>
      </div>
    </Link>
  );
}
function ScheduledSpace({
  space,
  onReminder,
}: {
  space: SpaceSummary;
  onReminder: (id: string, enabled: boolean) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <article className="sp-schedule-row">
      <Link to={`/network/spaces/${space.id}`} className="sp-schedule-topic">
        <SpaceAvatar small person={space.host} />
        <span>
          <strong>{space.title}</strong>
          <small>
            {space.host_name} · {space.company_name}
          </small>
        </span>
      </Link>
      <span className="sp-schedule-time">
        <CalendarDays size={16} />
        <time dateTime={space.starts_at}>{when(space.starts_at)}</time>
      </span>
      <button
        className={`sp-icon sp-reminder${space.reminded ? " is-set" : ""}`}
        disabled={busy}
        aria-label={
          space.reminded
            ? `Remove reminder for ${space.title}`
            : `Remind me about ${space.title}`
        }
        aria-pressed={space.reminded}
        title={space.reminded ? "Reminder set" : "Remind me"}
        onClick={async () => {
          setBusy(true);
          try {
            await onReminder(space.id, !space.reminded);
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? (
          <LoaderCircle size={19} className="sp-spin" />
        ) : space.reminded ? (
          <BellRing size={19} />
        ) : (
          <Bell size={19} />
        )}
      </button>
    </article>
  );
}
export function SpacesFeedStrip() {
  const audio = useSpaces(),
    { enabled } = audio;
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
          <button
            className="sp-feed-room"
            key={s.id}
            disabled={audio.connecting}
            onClick={() => {
              if (audio.current?.id === s.id) audio.setDockOpen(true);
              else void audio.join(s.id);
            }}
            aria-label={`Listen to ${s.title}`}
          >
            <SpeakerFaces space={s} />
            <strong>{s.title}</strong>
            <ChevronRight size={18} />
          </button>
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
  const spaces = useSpaces();
  const [scheduled, setScheduled] = useState(false),
    [title, setTitle] = useState(""),
    [date, setDate] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!scheduled && spaces.current?.is_host) {
      setError("End or leave your current Space before starting another.");
      spaces.requestExit(spaces.current);
      return;
    }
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
        <h2>Start a Space</h2>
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
          <span className="sp-pilot">
            <LockKeyhole size={14} />
            Private pilot
          </span>
          <h1>Spaces</h1>
          <p>Conversations with your industry.</p>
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
                <AudioLines size={20} />
                Live now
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
              <h2>
                <CalendarDays size={20} />
                Coming up
              </h2>
              <div className="sp-schedule-list">
                {items
                  .filter((s) => s.status === "scheduled")
                  .map((s) => (
                    <ScheduledSpace
                      key={s.id}
                      space={s}
                      onReminder={async (id, enabled) => {
                        try {
                          await post(`/spaces/${id}/reminder`, { enabled });
                          setItems((list) =>
                            list.map((item) =>
                              item.id === id
                                ? { ...item, reminded: enabled }
                                : item,
                            ),
                          );
                          setError("");
                        } catch (e) {
                          setError((e as Error).message);
                        }
                      }}
                    />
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
