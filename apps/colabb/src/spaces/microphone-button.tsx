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
  const action = muted ? "Unmute" : "Mute";
  return (
    <button
      type="button"
      className={`sp-speaking-control sp-mic-button${!muted ? " is-live" : ""}`}
      onClick={onToggle}
      disabled={busy}
      aria-label={`${action} microphone`}
      aria-busy={busy}
      title={busy ? "Updating microphone…" : `${action} microphone`}
    >
      {busy ? (
        <LoaderCircle size={20} className="sp-spin" />
      ) : muted ? (
        <MicOff size={20} />
      ) : (
        <Mic size={20} />
      )}
      <span className="sp-speaking-status">
        {compact ? action.toUpperCase() : action}
      </span>
    </button>
  );
}
