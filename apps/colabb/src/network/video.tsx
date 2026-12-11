import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  LoaderCircle,
  Maximize2,
  Minimize2,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
} from "lucide-react";
import type { NetworkAttachment } from "./types";

// Keep sound and playback limited to one post when two videos share the viewport.
let activeVideo: HTMLVideoElement | null = null;
const timeLabel = (seconds: number) => {
  const value = Math.floor(Number.isFinite(seconds) ? seconds : 0);
  return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, "0")}`;
};

export function PostVideo({
  file,
  src,
  onOpen,
  actions,
}: {
  file: NetworkAttachment;
  src: string;
  onOpen?: (file: NetworkAttachment) => void;
  actions?: ReactNode;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const visible = useRef(false);
  const manuallyPaused = useRef(false);
  const manuallyStarted = useRef(false);
  const prefersMuted = useRef(false);
  const playAttempt = useRef(0);
  const [loaded, setLoaded] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [soundBlocked, setSoundBlocked] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [failed, setFailed] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);
  const [ratio, setRatio] = useState(
    file.width && file.height ? file.width / file.height : 16 / 9,
  );

  async function play() {
    if (document.documentElement.dataset.spaceAudio === "on") return;
    const element = video.current;
    if (!element?.getAttribute("src")) return;
    const attempt = ++playAttempt.current;
    element.muted = prefersMuted.current;
    setMuted(element.muted);
    try {
      await element.play();
      if (attempt === playAttempt.current) setSoundBlocked(false);
    } catch (error) {
      if (
        attempt !== playAttempt.current ||
        !visible.current ||
        document.hidden
      )
        return;
      // Audible autoplay requires browser permission. Keep the video usable
      // with a silent fallback and a deliberate, accessible sound control.
      if (
        (error as DOMException).name === "NotAllowedError" &&
        !element.muted
      ) {
        element.muted = true;
        setMuted(true);
        setSoundBlocked(true);
        try {
          await element.play();
        } catch {
          setBuffering(false);
        }
      } else setBuffering(false);
    }
  }
  function syncPlayback() {
    const saveData = (
      navigator as Navigator & { connection?: { saveData?: boolean } }
    ).connection?.saveData;
    if (
      visible.current &&
      document.documentElement.dataset.spaceAudio !== "on" &&
      !document.hidden &&
      !manuallyPaused.current &&
      (manuallyStarted.current ||
        (!saveData &&
          !window.matchMedia("(prefers-reduced-motion: reduce)").matches))
    )
      void play();
    else {
      playAttempt.current++;
      video.current?.pause();
      if (video.current) video.current.muted = true;
      setMuted(true);
    }
  }
  useEffect(() => {
    const element = video.current;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) setLoaded(true);
        visible.current = entry.intersectionRatio >= 0.5;
        syncPlayback();
      },
      { threshold: [0, 0.01, 0.5] },
    );
    if (element) observer.observe(element);
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    document.addEventListener("visibilitychange", syncPlayback);
    window.addEventListener("colabb:space-audio", syncPlayback);
    motion.addEventListener("change", syncPlayback);
    const changed = () =>
      setFullscreen(document.fullscreenElement === frame.current);
    document.addEventListener("fullscreenchange", changed);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", syncPlayback);
      window.removeEventListener("colabb:space-audio", syncPlayback);
      motion.removeEventListener("change", syncPlayback);
      document.removeEventListener("fullscreenchange", changed);
      element?.pause();
      if (element) element.muted = true;
      playAttempt.current++;
      if (activeVideo === element) activeVideo = null;
    };
  }, [src]);
  useEffect(() => {
    if (loaded) syncPlayback();
  }, [loaded]);

  function togglePlay() {
    if (!video.current) return;
    if (video.current.paused) {
      manuallyPaused.current = false;
      manuallyStarted.current = true;
      setLoaded(true);
      void play();
    } else {
      manuallyPaused.current = true;
      video.current.pause();
    }
  }
  async function expand() {
    try {
      if (document.fullscreenElement === frame.current)
        await document.exitFullscreen();
      else if (frame.current?.requestFullscreen)
        await frame.current.requestFullscreen();
      else onOpen?.(file);
    } catch {
      onOpen?.(file);
    }
  }
  return (
    <div
      className={`nw-video nw-video-player${playing ? " is-playing" : ""}${ratio < 1 ? " is-portrait" : " is-landscape"}`}
      ref={frame}
      role="group"
      aria-label={`Video: ${file.name}`}
    >
      <video
        ref={video}
        playsInline
        muted={muted}
        loop
        preload="metadata"
        aria-label={file.name}
        src={loaded ? src : undefined}
        poster={
          loaded && src.startsWith("/api/network-v2/files/")
            ? `${src}?poster=1&width=640`
            : undefined
        }
        style={{ aspectRatio: ratio }}
        onLoadedMetadata={(event) => {
          const element = event.currentTarget;
          if (element.videoWidth && element.videoHeight)
            setRatio(element.videoWidth / element.videoHeight);
          setDuration(Number.isFinite(element.duration) ? element.duration : 0);
        }}
        onPlay={(event) => {
          if (activeVideo && activeVideo !== event.currentTarget) {
            activeVideo.pause();
            activeVideo.muted = true;
          }
          activeVideo = event.currentTarget;
          setPlaying(true);
          setFailed(false);
        }}
        onPlaying={() => setBuffering(false)}
        onPause={() => {
          setPlaying(false);
          setBuffering(false);
        }}
        onWaiting={() => setBuffering(true)}
        onCanPlay={() => setBuffering(false)}
        onTimeUpdate={(event) => setTime(event.currentTarget.currentTime)}
        onVolumeChange={(event) => setMuted(event.currentTarget.muted)}
        onError={() => {
          setFailed(true);
          setBuffering(false);
        }}
      />
      {failed ? (
        <div className="nw-video-error" role="alert">
          <span>This video couldn’t load.</span>
          <button
            type="button"
            onClick={() => {
              setFailed(false);
              video.current?.load();
              play();
            }}
          >
            <RotateCcw size={16} /> Retry video
          </button>
        </div>
      ) : (
        <button
          type="button"
          className="nw-video-surface"
          aria-label={playing ? "Pause video" : "Play video"}
          title={playing ? "Pause" : "Play"}
          onClick={togglePlay}
        >
          {buffering ? (
            <span className="nw-video-center">
              <LoaderCircle size={26} className="nw-spin" />
            </span>
          ) : (
            !playing && (
              <span className="nw-video-center">
                <Play size={30} fill="currentColor" />
              </span>
            )
          )}
        </button>
      )}
      <div className="nw-video-shade" aria-hidden="true" />
      {actions}
      <div className="nw-video-toolbar">
        <button
          type="button"
          className={`nw-video-control nw-video-sound${soundBlocked ? " needs-sound" : ""}`}
          aria-label={muted ? "Unmute video" : "Mute video"}
          title={muted ? "Turn sound on" : "Mute"}
          onClick={() => {
            const element = video.current;
            if (!element) return;
            prefersMuted.current = !element.muted;
            element.muted = prefersMuted.current;
            setMuted(element.muted);
            setSoundBlocked(false);
            if (!element.muted && !manuallyPaused.current) void play();
          }}
        >
          {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
          {soundBlocked && <span>Sound on</span>}
        </button>
        <span className="nw-video-time" aria-hidden="true">
          {timeLabel(time)} / {timeLabel(duration)}
        </span>
        <button
          type="button"
          className="nw-video-control nw-video-fullscreen"
          aria-label={
            fullscreen
              ? "Exit video full screen"
              : `Open ${file.name} full screen`
          }
          onClick={expand}
        >
          {fullscreen ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
        </button>
        <input
          type="range"
          className="nw-video-progress"
          aria-label="Video progress"
          aria-valuetext={`${timeLabel(time)} of ${timeLabel(duration)}`}
          min={0}
          max={duration || 1}
          step={0.1}
          value={Math.min(time, duration || 1)}
          disabled={!duration || failed}
          style={
            {
              "--nw-video-progress": `${duration ? (time / duration) * 100 : 0}%`,
            } as React.CSSProperties
          }
          onChange={(event) => {
            if (video.current) {
              video.current.currentTime = Number(event.target.value);
              setTime(Number(event.target.value));
            }
          }}
        />
      </div>
    </div>
  );
}
