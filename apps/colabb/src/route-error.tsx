import { useEffect, useRef } from "react";
import { ArrowLeft, RefreshCw } from "lucide-react";
import { useNavigate, useRouteError } from "react-router-dom";
import { commitStartupView } from "./brand/startup";
import "./route-error.css";

export function routeErrorCopy(error: unknown) {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : "";
  const failedAsset =
    /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Loading (?:CSS )?chunk [\s\S]+ failed|Unable to preload CSS/i.test(
      message,
    );
  return failedAsset
    ? {
        title: "This page needs a refresh.",
        description:
          "Colabb may have been updated since you opened this tab. Refresh to load the latest version, or go back to your previous page.",
      }
    : {
        title: "This page couldn’t open.",
        description:
          "Refresh to try again, or go back to your previous page. If it still won’t open, please try again in a moment.",
      };
}

// Keep this boundary in the entry bundle. Recovery must not depend on another
// lazy page or automatically reload a tab that may contain unsaved work.
export function RouteErrorBoundary() {
  const error = useRouteError();
  const navigate = useNavigate();
  const heading = useRef<HTMLHeadingElement>(null);
  const copy = routeErrorCopy(error);
  useEffect(() => {
    commitStartupView();
    heading.current?.focus();
  }, []);
  return (
    <main
      className="colabb-route-recovery"
      aria-labelledby="route-recovery-title"
    >
      <div className="colabb-route-recovery-brand" aria-label="Colabb">
        <svg viewBox="10 29 80 42" aria-hidden="true">
          <path d="M10 29L10 71L46.37306695894642 50Z" />
          <path d="M90 29L90 71L53.62693304105358 50Z" />
        </svg>
        <span>Colabb</span>
      </div>
      <section className="colabb-route-recovery-card">
        <span className="colabb-route-recovery-icon" aria-hidden="true">
          <RefreshCw size={26} strokeWidth={1.6} />
        </span>
        <h1 id="route-recovery-title" ref={heading} tabIndex={-1}>
          {copy.title}
        </h1>
        <p>{copy.description}</p>
        <div className="colabb-route-recovery-actions">
          <button
            className="colabb-route-recovery-refresh"
            onClick={() => window.location.reload()}
          >
            <RefreshCw size={17} aria-hidden="true" />
            Refresh page
          </button>
          <button
            className="colabb-route-recovery-back"
            onClick={() => {
              if (
                typeof window.history.state?.idx === "number" &&
                window.history.state.idx > 0
              )
                navigate(-1);
              else navigate("/network", { replace: true });
            }}
          >
            <ArrowLeft size={17} aria-hidden="true" />
            Back
          </button>
        </div>
        <p className="colabb-route-recovery-note">
          Refreshing may discard changes you haven’t saved.
        </p>
      </section>
    </main>
  );
}
