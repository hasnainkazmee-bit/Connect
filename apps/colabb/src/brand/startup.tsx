// Only the initial document load is covered. Later route changes keep their
// existing local loading states and never bring the startup screen back.
declare global {
  interface Window {
    colabbStartup?: { start(): void; ready(): void; fail(): void };
  }
}
const initialProfileDocument = typeof document !== "undefined" && document.querySelector(".seo-profile") ? document.getElementById("root")?.innerHTML : "";
let committed = false;
let finished = false;
let frame = 0;
// Shared Network components also render at build time for public previews.
if (typeof window !== "undefined") window.colabbStartup?.start();

function revealWhenReady() {
  cancelAnimationFrame(frame);
  if (finished || !committed) return;
  // Reveal the committed shell. Each section owns its loading and error states;
  // unrelated requests must never keep the entire application covered.
  frame = requestAnimationFrame(() => {
    frame = requestAnimationFrame(() => {
      if (finished || !committed) return;
      finished = true;
      window.colabbStartup?.ready();
      // Also recover if an intermediary stripped the nonce-bearing bootstrap.
      document.getElementById("root")?.removeAttribute("inert");
      document.getElementById("colabb-startup")?.classList.add("is-leaving");
      if (!window.colabbStartup) document.getElementById("colabb-startup")?.remove();
    });
  });
}

export function commitStartupView() {
  committed = true;
  if (!document.documentElement.hasAttribute("data-first")) {
    revealWhenReady();
    return;
  }
  // Avoid replacing a usable public page with a Suspense fallback or skeleton.
  // Let error/other routes through and never hold the shell for unrelated reads.
  const root = document.getElementById("root")!;
  const styles = [...document.querySelectorAll<HTMLLinkElement>("link[data-application-css]")];
  const observer = new MutationObserver(check);
  const timeout = window.setTimeout(finish, 3000);
  function finish() {
    observer.disconnect();
    window.clearTimeout(timeout);
    for (const style of styles) {
      style.removeEventListener("load", check);
      style.removeEventListener("error", check);
    }
    revealWhenReady();
  }
  function check() {
    if (styles.some(style => style.isConnected && !style.sheet)) return;
    if (root.querySelector(".nw-feed-stream:not(:has(.nw-loading)), [role=alert]") ||
        location.pathname !== "/network" || location.hash === "#professionals") finish();
  }
  for (const style of styles) {
    style.addEventListener("load", check);
    style.addEventListener("error", check);
  }
  observer.observe(root, { childList: true, subtree: true });
  check();
}

export function StartupPlaceholder() {
  if (initialProfileDocument) return <div dangerouslySetInnerHTML={{__html:initialProfileDocument}}/>;
  return (
    <main className="colabb-startup-placeholder" aria-label="Opening Colabb" aria-busy="true">
      <div className="colabb-startup-brand" aria-hidden="true">
        <svg className="colabb-startup-symbol" viewBox="10 29 80 42">
          <path className="colabb-startup-left" d="M10 29L10 71L46.37306695894642 50Z" />
          <path className="colabb-startup-right" d="M90 29L90 71L53.62693304105358 50Z" />
        </svg>
        <img src="/brand/marks/wordmark-ink.svg" alt="" width="234" height="52" />
      </div>
    </main>
  );
}
