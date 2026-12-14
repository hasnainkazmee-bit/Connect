import { useEffect, useRef, useState } from "react";
import { LoaderCircle, LogOut, Square, X } from "lucide-react";
import type { SpaceDetail } from "./types";

export function SpaceExitDialog({
  space,
  joined,
  onEnd,
  onLeave,
  onClose,
}: {
  space: SpaceDetail;
  joined: boolean;
  onEnd: () => Promise<void>;
  onLeave: () => Promise<void>;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const scheduled = space.status === "scheduled";
  useEffect(() => {
    const el = dialog.current;
    el?.showModal();
    return () => el?.close();
  }, []);
  async function finish() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await onEnd();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      className="sp-exit-dialog"
      aria-labelledby="sp-exit-title"
      aria-describedby="sp-exit-description"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div className="sp-exit-content">
        <button
          autoFocus
          className="sp-icon sp-exit-close"
          aria-label="Keep Space open"
          disabled={busy}
          onClick={onClose}
        >
          <X size={20} />
        </button>
        <span className="sp-exit-symbol">
          <Square size={23} />
        </span>
        <h2 id="sp-exit-title">
          {scheduled ? "Cancel this Space?" : "End this Space?"}
        </h2>
        <p id="sp-exit-description">
          {scheduled
            ? "This removes the scheduled conversation and its reminders."
            : "This ends the conversation and disconnects everyone."}
        </p>
        <p className="sp-exit-topic">{space.title}</p>
        {error && (
          <p className="sp-error" role="alert">
            {error}
          </p>
        )}
        <button
          className="sp-button sp-end-confirm"
          disabled={busy}
          onClick={() => void finish()}
        >
          {busy ? (
            <LoaderCircle size={18} className="sp-spin" />
          ) : (
            <Square size={17} />
          )}
          {busy
            ? scheduled
              ? "Cancelling…"
              : "Ending…"
            : scheduled
              ? "Cancel Space"
              : "End for everyone"}
        </button>
        {joined && !scheduled && (
          <button
            className="sp-button sp-leave-only"
            disabled={busy}
            onClick={() => {
              void onLeave();
              onClose();
            }}
          >
            <LogOut size={18} />
            Leave only
          </button>
        )}
        {joined && !scheduled && (
          <small>Leave only keeps the conversation open for others.</small>
        )}
        <button className="sp-text" disabled={busy} onClick={onClose}>
          {scheduled ? "Keep scheduled" : "Stay in the Space"}
        </button>
      </div>
    </dialog>
  );
}
