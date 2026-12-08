/** Scroll the nearest Network pane without pulling the fixed shell underneath its header. */
export function revealInNetwork(element: HTMLElement | null, center = false) {
  if (!element) return;
  const pane = element.closest<HTMLElement>(".nw-main, .nw-task-scroll");
  if (!pane) {
    element.scrollIntoView({ block: "nearest", behavior: "instant" });
    return;
  }
  const target = element.getBoundingClientRect();
  const bounds = pane.getBoundingClientRect();
  const top =
    pane.scrollTop +
    target.top -
    bounds.top -
    (center ? (pane.clientHeight - target.height) / 2 : 12);
  pane.scrollTo({ top: Math.max(0, top), behavior: "instant" });
}
