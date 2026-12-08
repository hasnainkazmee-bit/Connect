// Keep the useful public profile rendered by the server while the interactive
// route loads. This snapshot contains only the same public HTML sent to visitors.
const initialPath =
  typeof window === "undefined" ? "" : window.location.pathname;
const initialProfile =
  typeof document === "undefined"
    ? ""
    : document.querySelector(".seo-profile")?.outerHTML || "";
export function ProfilePlaceholder() {
  if (initialProfile && window.location.pathname === initialPath)
    return (
      <div
        aria-busy="true"
        dangerouslySetInnerHTML={{ __html: initialProfile }}
      />
    );
  return (
    <div
      className="profile-loading-frame"
      role="status"
      aria-label="Loading company profile"
    >
      <div />
      <span>Loading company profile…</span>
    </div>
  );
}
export function hasInitialProfile() {
  return !!initialProfile && window.location.pathname === initialPath;
}
