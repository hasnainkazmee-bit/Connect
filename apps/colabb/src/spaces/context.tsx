import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Link, useLocation } from "react-router-dom";
import {
  AudioLines,
  ArrowUpRight,
  LogOut,
  Volume2,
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
    location = useLocation();
  const [enabled, setEnabled] = useState(false),
    [checking, setChecking] = useState(true),
    [current, setCurrent] = useState<SpaceDetail | null>(null),
    [connecting, setConnecting] = useState(false),
    [error, setError] = useState(""),
    [muted, setMuted] = useState(true),
    [micBusy, setMicBusy] = useState(false),
    [audioBlocked, setAudioBlocked] = useState(false),
    [speaking, setSpeaking] = useState<string[]>([]);
  const room = useRef<Room | null>(null),
    connection = useRef<{ id: string; admission_id: string } | null>(null),
    audio = useRef<HTMLDivElement>(null),
    micOperation = useRef<Room | null>(null),
    generation = useRef(0);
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
    void old?.disconnect();
    audio.current?.replaceChildren();
    setCurrent(null);
    setSpeaking([]);
    setMuted(true);
    micOperation.current = null;
    setMicBusy(false);
    setConnecting(false);
    setAudioBlocked(false);
    setAudioActive(false);
    if (c)
      await post(`/spaces/${c.id}/leave`, {
        admission_id: c.admission_id,
      }).catch(() => {});
  }
  async function refresh() {
    const c = connection.current;
    if (!c) return;
    try {
      const data = await api<SpaceDetail>(`/spaces/${c.id}`);
      if (connection.current !== c) return;
      if (data.status !== "live" || data.me?.banned_at || data.me?.left_at) {
        await leave();
        setError(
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
    await leave();
    const turn = ++generation.current;
    setConnecting(true);
    setError("");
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
      next.on(sdk.RoomEvent.TrackMuted, () =>
        setMuted(!connected.localParticipant.isMicrophoneEnabled),
      );
      next.on(sdk.RoomEvent.TrackUnmuted, () =>
        setMuted(!connected.localParticipant.isMicrophoneEnabled),
      );
      next.on(sdk.RoomEvent.AudioPlaybackStatusChanged, () =>
        setAudioBlocked(!connected.canPlaybackAudio),
      );
      next.on(sdk.RoomEvent.LocalTrackUnpublished, () =>
        setMuted(!connected.localParticipant.isMicrophoneEnabled),
      );
      next.on(sdk.RoomEvent.Disconnected, () => {
        if (established && room.current === connected) {
          void leave();
          setError("Audio disconnected. Open the Space to reconnect.");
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
  async function enableAudio() {
    try {
      await room.current?.startAudio();
      setAudioBlocked(false);
    } catch {
      setError("Your browser blocked audio. Try the sound button again.");
    }
  }
  useEffect(() => {
    setEnabled(false);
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
        join,
        leave,
        toggleMic,
        enableAudio,
        refresh,
      }}
    >
      {children}
      <div ref={audio} className="sp-audio-elements" aria-hidden="true" />
      {(current || connecting) && !inRoom && (
        <aside className="sp-mini" aria-label="Live Space player">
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
                : current?.me?.role !== "listener"
                  ? muted
                    ? "MIC OFF"
                    : "MIC LIVE"
                  : "LISTENING"}
            </small>
            <strong>{current?.title || "Opening your Space"}</strong>
          </Link>
          {audioBlocked ? (
            <button
              onClick={() => void enableAudio()}
              aria-label="Enable Space audio"
            >
              <Volume2 size={20} />
            </button>
          ) : current?.me && current.me.role !== "listener" ? (
            <MicrophoneButton
              compact
              muted={muted}
              busy={micBusy}
              onToggle={() => void toggleMic()}
            />
          ) : null}
          <Link
            to={current ? `/network/spaces/${current.id}` : "/network/spaces"}
            aria-label="Expand Space"
          >
            <ArrowUpRight size={20} />
          </Link>
          <button onClick={() => void leave()} aria-label="Leave Space">
            <LogOut size={19} />
          </button>
        </aside>
      )}
    </SpacesContext.Provider>
  );
}
const locationOrigin = () => window.location.origin;
