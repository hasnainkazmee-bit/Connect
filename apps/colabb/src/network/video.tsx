import { useEffect, useRef, useState } from "react";
import {
  LoaderCircle,
  Maximize2,
  Minimize2,
  Pause,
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
}: {
  file: NetworkAttachment;
  src: string;
  onOpen?: (file: NetworkAttachment) => void;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const visible = useRef(false);
  const manuallyPaused = useRef(false);
  const manuallyStarted = useRef(false);
  const [loaded, setLoaded] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(true);
  const [buffering, setBuffering] = useState(false);
  const [failed, setFailed] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);
  const [ratio, setRatio] = useState(
    file.width && file.height ? `${file.width} / ${file.height}` : "16 / 9",
  );

  function play() {
    const element = video.current;
    if (!element?.getAttribute("src")) return;
    // Browsers may reject autoplay. Leave a working play button in that case.
    void element.play().catch(() => setBuffering(false));
  }
  function syncPlayback() {
    const saveData = (
      navigator as Navigator & { connection?: { saveData?: boolean } }
    ).connection?.saveData;
    if (
      visible.current &&
      !document.hidden &&
      !manuallyPaused.current &&
      (manuallyStarted.current ||
        (!saveData &&
          !window.matchMedia("(prefers-reduced-motion: reduce)").matches))
    )
      play();
    else video.current?.pause();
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
    motion.addEventListener("change", syncPlayback);
    const changed = () =>
      setFullscreen(document.fullscreenElement === frame.current);
    document.addEventListener("fullscreenchange", changed);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", syncPlayback);
      motion.removeEventListener("change", syncPlayback);
      document.removeEventListener("fullscreenchange", changed);
      element?.pause();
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
      play();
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
      className={`nw-video nw-video-player${playing ? " is-playing" : ""}`}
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
            setRatio(`${element.videoWidth} / ${element.videoHeight}`);
          setDuration(Number.isFinite(element.duration) ? element.duration : 0);
        }}
        onPlay={(event) => {
          if (activeVideo && activeVideo !== event.currentTarget)
            activeVideo.pause();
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
          {playing && (
            <span className="nw-video-hover-pause">
              <Pause size={28} fill="currentColor" />
            </span>
          )}
        </button>
      )}
      <div className="nw-video-toolbar">
        <button
          type="button"
          className="nw-video-control"
          aria-label={muted ? "Unmute video" : "Mute video"}
          onClick={() => {
            if (video.current) video.current.muted = !video.current.muted;
          }}
        >
          {muted ? <VolumeX size={19} /> : <Volume2 size={19} />}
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
