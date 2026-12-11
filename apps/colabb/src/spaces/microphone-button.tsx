import { LoaderCircle, Mic, MicOff } from "lucide-react";

export function MicrophoneButton({
  muted,
  busy,
  onToggle,
  compact = false,
}: {
  muted: boolean;
  busy: boolean;
  onToggle: () => void;
  compact?: boolean;
}) {
  return (
    <button
      className={`sp-mic-button${!muted ? " is-on" : ""}${compact ? " is-compact" : ""}`}
      onClick={onToggle}
      disabled={busy}
      aria-label={muted ? "Unmute microphone" : "Mute microphone"}
      aria-busy={busy}
      title={
        busy
          ? "Updating microphone…"
          : muted
            ? "Unmute microphone"
            : "Mute microphone"
      }
    >
      {busy ? (
        <LoaderCircle size={20} className="sp-spin" />
      ) : muted ? (
        <MicOff size={20} />
      ) : (
        <Mic size={20} />
      )}
    </button>
  );
}
