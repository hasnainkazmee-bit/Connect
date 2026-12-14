import { useEffect, useRef, useState } from "react";
import { Check, Copy, Share2 } from "lucide-react";
import { useApp } from "./context";
import { useSite } from "./shared-controls";
import "./brand/sharing.css";

export function ShareButton({
  path,
  title,
  label = "Share",
  className = "button share-button",
  iconOnly = false,
  copyOnDesktop = false,
}: {
  path: string;
  title: string;
  label?: string;
  className?: string;
  iconOnly?: boolean;
  copyOnDesktop?: boolean;
}) {
  const app = useApp(),
    site = useSite();
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timeout = window.setTimeout(() => setCopied(false), 2500);
    return () => window.clearTimeout(timeout);
  }, [copied]);
  const url = new URL(path, site.appOrigin).href;
  async function share() {
    if (busy) return;
    setBusy(true);
    try {
      if (navigator.share && window.matchMedia("(pointer: coarse)").matches) {
        try {
          await navigator.share({ title, url });
          return;
        } catch (error) {
          if ((error as DOMException).name === "AbortError") return;
          // Unsupported hosts and denied native sharing still have a copyable link.
        }
      }
      if (copyOnDesktop) {
        try {
          await navigator.clipboard.writeText(url);
          setCopied(true);
          return;
        } catch {
          // The standard share page still provides a selectable URL if copying is denied.
        }
      }
      // A dialog outside a full-screen video is otherwise invisible.
      if (document.fullscreenElement) {
        try {
          await document.exitFullscreen();
        } catch {}
      }
      app?.open(<ShareLinkDialog title={title} url={url} />);
    } finally {
      setBusy(false);
    }
  }
  return (
    <button
      type="button"
      className={className}
      aria-label={copied ? "Link copied" : label}
      title={copied ? "Link copied" : label}
      disabled={busy}
      onClick={() => void share()}
    >
      {copied ? (
        <Check size={20} aria-hidden="true" />
      ) : (
        <Share2 size={20} aria-hidden="true" />
      )}
      {!iconOnly && <span>{label}</span>}
    </button>
  );
}

function ShareLinkDialog({ title, url }: { title: string; url: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [copied, setCopied] = useState(false),
    [error, setError] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setError("");
    } catch {
      input.current?.focus();
      input.current?.select();
      setError("Copy the selected link to share it.");
    }
  }
  return (
    <section className="manage-dialog share-link-dialog">
      <header className="manage-heading">
        <h2>Share link</h2>
        <p>{title}</p>
      </header>
      <label className="share-address">
        Link
        <input
          ref={input}
          readOnly
          value={url}
          aria-label="Share link"
          onFocus={(e) => e.currentTarget.select()}
        />
      </label>
      <p role="status" className="share-link-status">
        {error || (copied ? "Link copied" : "")}
      </p>
      <button
        type="button"
        className="button primary"
        onClick={() => void copy()}
      >
        {copied ? <Check size={17} /> : <Copy size={17} />}
        {copied ? "Copied" : "Copy link"}
      </button>
    </section>
  );
}
