import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  AudioLines,
  ArrowUpRight,
  LogOut,
  Volume2,
  Square,
  X,
  LoaderCircle,
} from "lucide-react";
import type {
  Room,
  RemoteTrack,
  RemoteTrackPublication,
  RemoteParticipant,
} from "livekit-client";
import { useApp } from "../context";
import { api, post } from "../api";
import type { SpaceDetail } from "./types";
import { MicrophoneButton } from "./microphone-button";
import { SpaceExitDialog } from "./exit-dialog";
import "./spaces.css";

type Context = {
  enabled: boolean;
  checking: boolean;
  current: SpaceDetail | null;
  connecting: boolean;
  error: string;
  muted: boolean;
  micBusy: boolean;
  audioBlocked: boolean;
  speaking: string[];
  mutedPeople: string[];
  soundMuted: boolean;
  dockOpen: boolean;
  setDockOpen: (open: boolean) => void;
  setCompanionVisible: (visible: boolean) => void;
  toggleSound: () => Promise<void>;
  requestExit: (space: SpaceDetail) => void;
  join: (id: string) => Promise<void>;
  leave: () => Promise<void>;
  toggleMic: () => Promise<void>;
  enableAudio: () => Promise<void>;
  refresh: () => Promise<void>;
};
const SpacesContext = createContext<Context>(null!);
export const useSpaces = () => useContext(SpacesContext);
export function SpacesProvider({ children }: { children: ReactNode }) {
  const { session } = useApp(),
    location = useLocation(),
    navigate = useNavigate();
  const [enabled, setEnabled] = useState(false),
    [checking, setChecking] = useState(true),
    [current, setCurrent] = useState<SpaceDetail | null>(null),
    [connecting, setConnecting] = useState(false),
    [error, setError] = useState(""),
    [muted, setMuted] = useState(true),
    [micBusy, setMicBusy] = useState(false),
    [audioBlocked, setAudioBlocked] = useState(false),
    [speaking, setSpeaking] = useState<string[]>([]),
    [mutedPeople, setMutedPeople] = useState<string[]>([]),
    [soundMuted, setSoundMuted] = useState(false),
    [dockOpen, setDockOpen] = useState(true),
    [companionVisible, setCompanionVisible] = useState(false),
    [exitTarget, setExitTarget] = useState<SpaceDetail | null>(null),
    [notice, setNotice] = useState("");
  const room = useRef<Room | null>(null),
    connection = useRef<{ id: string; admission_id: string } | null>(null),
    audio = useRef<HTMLDivElement>(null),
    micOperation = useRef<Room | null>(null),
    generation = useRef(0),
    outputMuted = useRef(false),
    ending = useRef<string | null>(null);
  const setAudioActive = (active: boolean) => {
    if (active) document.documentElement.dataset.spaceAudio = "on";
    else delete document.documentElement.dataset.spaceAudio;
    window.dispatchEvent(new Event("colabb:space-audio"));
  };
  async function leave() {
    generation.current++;
    const c = connection.current;
    connection.current = null;
    const old = room.current;
    room.current = null;
    void old?.disconnect().catch(() => {});
    audio.current?.replaceChildren();
    setCurrent(null);
    setSpeaking([]);
    setMutedPeople([]);
    setMuted(true);
    micOperation.current = null;
    setMicBusy(false);
    setConnecting(false);
    setAudioBlocked(false);
    setError("");
    setDockOpen(false);
    setSoundMuted(false);
    outputMuted.current = false;
    setAudioActive(false);
    if (c)
      await post(`/spaces/${c.id}/leave`, {
        admission_id: c.admission_id,
      }).catch(() => {});
  }
  function requestExit(space: SpaceDetail) {
    if (space.is_host) setExitTarget(space);
    else {
      void leave();
      setNotice("You left the Space.");
    }
  }
  async function endSpace() {
    if (!exitTarget || ending.current) return;
    const target = exitTarget;
    ending.current = target.id;
    try {
      await post(`/spaces/${target.id}/end`);
      if (connection.current?.id === target.id) void leave();
      setExitTarget(null);
      setNotice(
        target.status === "scheduled"
          ? "Space cancelled."
          : "Space ended for everyone.",
      );
      if (location.pathname === `/network/spaces/${target.id}`)
        navigate("/network/spaces");
    } finally {
      ending.current = null;
    }
  }
  async function refresh() {
    const c = connection.current;
    if (!c) return;
    try {
      const data = await api<SpaceDetail>(`/spaces/${c.id}`);
      if (connection.current !== c) return;
      if (data.status !== "live" || data.me?.banned_at || data.me?.left_at) {
        void leave();
        setNotice(
          data.status === "live"
            ? "You have left this Space."
            : "This Space has ended.",
        );
        return;
      }
      setCurrent(data);
    } catch (e) {
      if (
        (e as { status?: number }).status === 403 ||
        (e as { status?: number }).status === 404
      ) {
        await leave();
        setError("Spaces access is no longer available.");
      }
    }
  }
  async function join(id: string) {
    if (connection.current?.id === id || connecting) return;
    if (connection.current && current?.is_host) {
      setNotice("End or leave your current Space before joining another.");
      setExitTarget(current);
      return;
    }
    await leave();
    const turn = ++generation.current;
    setConnecting(true);
    setError("");
    setNotice("");
    setDockOpen(true);
    let next: Room | null = null;
    try {
      const sdk = await import("livekit-client");
      if (turn !== generation.current) return;
      const ticket = await post<{
        id: string;
        admission_id: string;
        url: string;
        token: string;
      }>(`/spaces/${id}/join`);
      if (turn !== generation.current) return;
      connection.current = { id, admission_id: ticket.admission_id };
      next = new sdk.Room({
        adaptiveStream: true,
        dynacast: true,
        audioCaptureDefaults: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        publishDefaults: { audioPreset: sdk.AudioPresets.speech },
      });
      room.current = next;
      const connected = next;
      let established = false;
      const attach = (
        track: RemoteTrack,
        _pub: RemoteTrackPublication,
        _person: RemoteParticipant,
      ) => {
        if (track.kind === "audio") {
          const element = track.attach();
          element.muted = outputMuted.current;
          audio.current?.append(element);
        }
      };
      next.on(sdk.RoomEvent.TrackSubscribed, attach);
      next.on(sdk.RoomEvent.TrackUnsubscribed, (track) =>
        track.detach().forEach((el) => el.remove()),
      );
      next.on(sdk.RoomEvent.ActiveSpeakersChanged, (people) =>
        setSpeaking(people.map((p) => p.identity)),
      );
      const syncMicrophones = () => {
        if (room.current !== connected) return;
        setMuted(!connected.localParticipant.isMicrophoneEnabled);
        setMutedPeople(
          [connected.localParticipant, ...connected.remoteParticipants.values()]
            .filter((p) => !p.isMicrophoneEnabled)
            .map((p) => p.identity),
        );
      };
      next.on(sdk.RoomEvent.TrackMuted, syncMicrophones);
      next.on(sdk.RoomEvent.TrackUnmuted, syncMicrophones);
      next.on(sdk.RoomEvent.TrackPublished, syncMicrophones);
      next.on(sdk.RoomEvent.TrackUnpublished, syncMicrophones);
      next.on(sdk.RoomEvent.ParticipantConnected, syncMicrophones);
      next.on(sdk.RoomEvent.ParticipantDisconnected, syncMicrophones);
      next.on(sdk.RoomEvent.AudioPlaybackStatusChanged, () =>
        setAudioBlocked(!connected.canPlaybackAudio),
      );
      next.on(sdk.RoomEvent.LocalTrackUnpublished, syncMicrophones);
      next.on(sdk.RoomEvent.Disconnected, () => {
        if (established && room.current === connected) {
          void leave();
          if (ending.current === id) return;
          const stopped = generation.current;
          // A deliberate room close/removal must not look like a transport failure.
          void api<SpaceDetail>(`/spaces/${id}`)
            .then((detail) => {
              if (generation.current !== stopped) return;
              setNotice(
                detail.status !== "live"
                  ? "This Space has ended."
                  : detail.me?.banned_at
                    ? "You were removed from this Space."
                    : "Audio disconnected. Open the Space to reconnect.",
              );
            })
            .catch(() => {
              if (generation.current === stopped)
                setNotice("Audio disconnected. Open the Space to reconnect.");
            });
        }
      });
      next.on(sdk.RoomEvent.Reconnecting, () =>
        setError("Reconnecting to the conversation…"),
      );
      next.on(sdk.RoomEvent.Reconnected, () => {
        setError("");
        void refresh();
      });
      const url = new URL(ticket.url, locationOrigin());
      url.protocol =
        url.protocol === "https:"
          ? "wss:"
          : url.protocol === "http:"
            ? "ws:"
            : url.protocol;
      setAudioActive(true);
      await next.connect(url.href, ticket.token, { autoSubscribe: true });
      if (turn !== generation.current) {
        void next.disconnect();
        return;
      }
      await post(`/spaces/${id}/ready`, { admission_id: ticket.admission_id });
      await next.startAudio().catch(() => setAudioBlocked(true));
      await refresh();
      established = true;
      syncMicrophones();
    } catch (e) {
      if (turn === generation.current) {
        await leave();
        setError(
          (e as Error).message ||
            "Could not connect to audio. Please try again.",
        );
      } else void next?.disconnect();
    } finally {
      if (turn === generation.current) setConnecting(false);
    }
  }
  async function toggleMic() {
    const activeRoom = room.current;
    if (!activeRoom || micOperation.current) return;
    micOperation.current = activeRoom;
    setMicBusy(true);
    setError("");
    try {
      await activeRoom.localParticipant.setMicrophoneEnabled(
        !activeRoom.localParticipant.isMicrophoneEnabled,
      );
      if (room.current === activeRoom)
        setMuted(!activeRoom.localParticipant.isMicrophoneEnabled);
    } catch {
      if (room.current === activeRoom)
        setError(
          "Microphone unavailable. Allow microphone access in your browser and try again.",
        );
    } finally {
      if (micOperation.current === activeRoom) {
        micOperation.current = null;
        setMicBusy(false);
      }
    }
  }
  const blockedMessage =
    "Your browser blocked audio. Try the sound button again.";
  async function enableAudio() {
    try {
      await room.current?.startAudio();
      setAudioBlocked(false);
      setError((message) => (message === blockedMessage ? "" : message));
    } catch {
      setError(blockedMessage);
    }
  }
  async function toggleSound() {
    if (audioBlocked) {
      await enableAudio();
      return;
    }
    outputMuted.current = !outputMuted.current;
    setSoundMuted(outputMuted.current);
    audio.current?.querySelectorAll("audio").forEach((el) => {
      el.muted = outputMuted.current;
    });
  }
  useEffect(() => {
    setEnabled(false);
    setExitTarget(null);
    setNotice("");
    setChecking(!!session.user && !!session.activeCompanyId);
    void leave();
    const abort = new AbortController();
    if (session.user && session.activeCompanyId)
      void api<{ enabled: boolean }>("/spaces/access", { signal: abort.signal })
        .then((d) => setEnabled(d.enabled))
        .catch(() => {})
        .finally(() => {
          if (!abort.signal.aborted) setChecking(false);
        });
    return () => {
      abort.abort();
      void leave();
    };
  }, [session.user?.id, session.activeCompanyId]);
  useEffect(() => {
    if (!current) return;
    const poll = window.setInterval(() => {
      void refresh();
    }, 5000);
    const heartbeat = window.setInterval(() => {
      const c = connection.current;
      if (c)
        void post(`/spaces/${c.id}/heartbeat`, {
          admission_id: c.admission_id,
        }).catch((e) => {
          if ([401, 403, 404].includes(e.status)) void leave();
        });
    }, 20000);
    const exiting = () => {
      const c = connection.current;
      if (c) {
        navigator.sendBeacon(
          `/api/spaces/${c.id}/leave`,
          new Blob([JSON.stringify({ admission_id: c.admission_id })], {
            type: "application/json",
          }),
        );
      }
      void room.current?.disconnect();
    };
    window.addEventListener("pagehide", exiting);
    return () => {
      clearInterval(poll);
      clearInterval(heartbeat);
      window.removeEventListener("pagehide", exiting);
    };
  }, [current?.id]);
  const inRoom =
    current && location.pathname === `/network/spaces/${current.id}`;
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 8000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const alongside = current && dockOpen && companionVisible;
  return (
    <SpacesContext.Provider
      value={{
        enabled,
        checking,
        current,
        connecting,
        error,
        muted,
        micBusy,
        audioBlocked,
        speaking,
        mutedPeople,
        soundMuted,
        dockOpen,
        setDockOpen,
        setCompanionVisible,
        toggleSound,
        requestExit,
        join,
        leave,
        toggleMic,
        enableAudio,
        refresh,
      }}
    >
      {children}
      <div ref={audio} className="sp-audio-elements" aria-hidden="true" />
      {(current || connecting) && !inRoom && !alongside && (
        <aside className="sp-mini" aria-label="Live Space player">
          {error && (
            <p role="alert" className="sp-error">
              {error}
            </p>
          )}
          <span className="sp-mini-mark">
            {connecting ? (
              <LoaderCircle className="sp-spin" size={20} />
            ) : (
              <AudioLines size={20} />
            )}
          </span>
          <Link
            to={current ? `/network/spaces/${current.id}` : "/network/spaces"}
            className="sp-mini-topic"
          >
            <small>
              {connecting
                ? "CONNECTING"
                : current?.is_host
                  ? "HOSTING"
                  : current?.me?.role === "listener"
                    ? "LISTENING"
                    : "ON STAGE"}
            </small>
            <strong>{current?.title || "Opening your Space"}</strong>
          </Link>
          {audioBlocked && (
            <button
              className="sp-enable-audio"
              onClick={() => void enableAudio()}
              aria-label="Enable Space audio"
              title="Enable Space audio"
            >
              <Volume2 size={20} />
            </button>
          )}
          {current?.me && current.me.role !== "listener" && (
            <MicrophoneButton
              compact
              muted={muted}
              busy={micBusy}
              onToggle={() => void toggleMic()}
            />
          )}
          <button
            aria-label="Expand Space"
            title="Open Space"
            onClick={() => {
              if (current && /^\/network\/?$/.test(location.pathname))
                setDockOpen(true);
              else
                navigate(
                  current ? `/network/spaces/${current.id}` : "/network/spaces",
                );
            }}
          >
            <ArrowUpRight size={20} />
          </button>
          <button
            className={current?.is_host ? "sp-mini-end" : ""}
            onClick={() => (current ? requestExit(current) : void leave())}
            aria-label={
              current?.is_host ? "End Space for everyone" : "Leave Space"
            }
            title={current?.is_host ? "End or leave Space" : "Leave Space"}
          >
            {current?.is_host ? (
              <>
                <Square size={17} />
                <span>End</span>
              </>
            ) : (
              <LogOut size={19} />
            )}
          </button>
        </aside>
      )}
      {exitTarget && (
        <SpaceExitDialog
          key={exitTarget.id}
          space={exitTarget}
          joined={current?.id === exitTarget.id}
          onClose={() => setExitTarget(null)}
          onEnd={endSpace}
          onLeave={leave}
        />
      )}
      {notice && (
        <div className="sp-notice" role="status">
          <span>{notice}</span>
          <button
            aria-label="Dismiss Space notice"
            onClick={() => setNotice("")}
          >
            <X size={17} />
          </button>
        </div>
      )}
    </SpacesContext.Provider>
  );
}
const locationOrigin = () => window.location.origin;
