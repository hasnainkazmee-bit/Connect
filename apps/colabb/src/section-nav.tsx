import { useLayoutEffect, useRef, type ReactNode } from "react";

/** Reveal deep links within the tab strip without moving the page itself. */
export function SectionNav({
  label,
  className,
  active,
  children,
}: {
  label: string;
  className: string;
  active: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const nav = ref.current!;
    const updateEdges = () => {
      nav.toggleAttribute("data-clipped-left", nav.scrollLeft > 1);
      nav.toggleAttribute(
        "data-clipped-right",
        nav.scrollLeft + nav.clientWidth < nav.scrollWidth - 1,
      );
    };
    const reveal = (item: Element | null) => {
      if (item && nav.clientWidth && nav.scrollWidth > nav.clientWidth) {
        const bounds = nav.getBoundingClientRect();
        const tab = item.getBoundingClientRect();
        if (tab.left < bounds.left + 18)
          nav.scrollLeft += tab.left - bounds.left - 18;
        else if (tab.right > bounds.right - 18)
          nav.scrollLeft += tab.right - bounds.right + 18;
      }
      updateEdges();
    };
    const revealCurrent = () =>
      reveal(nav.querySelector('[aria-current="page"]'));
    const focus = (e: FocusEvent) => reveal(e.target as Element);
    const observer = new ResizeObserver(revealCurrent);
    observer.observe(nav);
    for (const item of nav.children) observer.observe(item);
    nav.addEventListener("scroll", updateEdges, { passive: true });
    nav.addEventListener("focusin", focus);
    revealCurrent();
    return () => {
      observer.disconnect();
      nav.removeEventListener("scroll", updateEdges);
      nav.removeEventListener("focusin", focus);
    };
  }, [active]);
  return (
    <nav className={className} aria-label={label} ref={ref}>
      {children}
    </nav>
  );
}
