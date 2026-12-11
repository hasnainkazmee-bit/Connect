import { ReferralBadge } from "../referral-badge";
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { Link } from "react-router-dom";
import {
  ArrowUpRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Plus,
  X,
} from "lucide-react";
import { CompanyLogo, companyPath } from "./common";
import { networkApi, networkError, networkPost } from "./client";
import type { NetworkBootstrap, NetworkCompany } from "./types";

type RecommendationState = {
  pool: NetworkCompany[];
  feed: NetworkCompany[];
  following: string[];
  lastFeedFollow: string | null;
  dismissed: string[];
  busy: string[];
  error: string;
  exposed: boolean;
  hidden: boolean;
  policy: NetworkBootstrap["recommendation_policy"];
  heading: NonNullable<NetworkBootstrap["recommendation_heading"]>;
  follow: (company: NetworkCompany, fromFeed?: boolean) => Promise<void>;
  dismiss: (id: string) => Promise<void>;
  hide: () => Promise<void>;
  expose: (eventId: string, ids: string[]) => Promise<void>;
  view: (eventId: string, ids: string[]) => Promise<void>;
};
const Recommendations = createContext<RecommendationState | null>(null);

export function CompanyRecommendationsProvider({
  bootstrap,
  children,
}: {
  bootstrap: NetworkBootstrap;
  children: ReactNode;
}) {
  const [pool, setPool] = useState(bootstrap.suggested_companies);
  // Freeze this visit's batch and position. Following doesn't shuffle the feed.
  const [feed] = useState(bootstrap.feed_suggested_companies || []);
  const [policy] = useState(bootstrap.recommendation_policy);
  const [heading] = useState(
    bootstrap.recommendation_heading || {
      title: "Companies matching your services",
      description:
        "Follow companies to see their project updates, products and news.",
    },
  );
  const [following, setFollowing] = useState(bootstrap.following_company_ids);
  const [lastFeedFollow, setLastFeedFollow] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [busy, setBusy] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [hidden, setHidden] = useState(false);
  const [exposed, setExposed] = useState(false);
  const pending = useRef(new Set<string>());
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  async function follow(company: NetworkCompany, fromFeed = false) {
    if (pending.current.has(company.id) || following.includes(company.id))
      return;
    pending.current.add(company.id);
    setBusy([...pending.current]);
    setError("");
    try {
      await networkPost(`/companies/${company.id}/follow`, { following: true });
      if (!mounted.current) return;
      setFollowing((ids) => [...new Set([...ids, company.id])]);
      if (fromFeed) setLastFeedFollow(company.id);
      if (!fromFeed && !exposed) setHidden(true);
      // Keep the surviving suggestions in place and append new candidates below.
      if (
        pool.filter(
          (c) =>
            !following.includes(c.id) &&
            c.id !== company.id &&
            !dismissed.includes(c.id),
        ).length < 6
      ) {
        const next = await networkApi<{ items: NetworkCompany[] }>(
          "/companies?suggested=true&limit=24",
        );
        if (mounted.current)
          setPool((old) => [
            ...old,
            ...next.items.filter((c) => !old.some((o) => o.id === c.id)),
          ]);
      }
    } catch (e) {
      if (mounted.current) setError(networkError(e));
    } finally {
      pending.current.delete(company.id);
      if (mounted.current) setBusy([...pending.current]);
    }
  }
  async function dismiss(id: string) {
    if (pending.current.has(id)) return;
    pending.current.add(id);
    setBusy([...pending.current]);
    setError("");
    try {
      await networkPost("/recommendations/feedback", {
        id: crypto.randomUUID(),
        kind: "dismiss",
        company_ids: [id],
      });
      if (mounted.current) setDismissed((ids) => [...ids, id]);
    } catch (e) {
      if (mounted.current) setError(networkError(e));
    } finally {
      pending.current.delete(id);
      if (mounted.current) setBusy([...pending.current]);
    }
  }
  async function hide() {
    setError("");
    try {
      await networkPost("/recommendations/feedback", {
        id: crypto.randomUUID(),
        kind: "hide",
        company_ids: [],
      });
      if (mounted.current) setHidden(true);
    } catch (e) {
      if (mounted.current) setError(networkError(e));
    }
  }
  async function expose(id: string, ids: string[]) {
    await networkPost("/recommendations/feedback", {
      id,
      kind: "impression",
      company_ids: ids,
      theme: heading.theme,
    });
    if (mounted.current) setExposed(true);
  }
  async function view(id: string, ids: string[]) {
    await networkPost("/recommendations/feedback", {
      id,
      kind: "card_view",
      company_ids: ids,
    });
  }
  return (
    <Recommendations.Provider
      value={{
        pool,
        feed,
        policy,
        heading,
        following,
        lastFeedFollow,
        dismissed,
        busy,
        error,
        exposed,
        hidden,
        follow,
        dismiss,
        hide,
        expose,
        view,
      }}
    >
      {children}
    </Recommendations.Provider>
  );
}

export function useRecommendationPosition() {
  const state = useContext(Recommendations);
  return state?.policy?.eligible && state.feed.length && !state.hidden
    ? state.policy.after_posts
    : null;
}

function Follow({
  company,
  state,
  fromFeed = false,
}: {
  company: NetworkCompany;
  state: RecommendationState;
  fromFeed?: boolean;
}) {
  const followed = state.following.includes(company.id);
  return (
    <button
      className="nw-button nw-recommend-follow"
      disabled={state.busy.includes(company.id) || followed}
      aria-pressed={followed}
      aria-label={`${followed ? "Following" : "Follow"} ${company.name}`}
      onClick={() => void state.follow(company, fromFeed)}
    >
      {followed ? <Check size={14} /> : <Plus size={14} />}
      {followed ? "Following" : "Follow"}
    </button>
  );
}

export function CompanySuggestions({
  bootstrap,
}: {
  bootstrap: NetworkBootstrap;
  onRefresh?: () => void;
}) {
  const state = useContext(Recommendations);
  const suggestions = (state?.pool || bootstrap.suggested_companies)
    .filter(
      (c) =>
        c.id !== bootstrap.viewer.company?.id &&
        !(state?.following || bootstrap.following_company_ids).includes(c.id) &&
        !state?.dismissed.includes(c.id),
    )
    .slice(0, 3);
  return (
    <section className="nw-panel nw-suggestions">
      <h2>Companies to follow</h2>
      <p className="nw-muted">
        {bootstrap.viewer.company
          ? "Find the expertise your company works with."
          : "Find companies that match your interests."}
      </p>
      {suggestions.map((company) => (
        <div className="nw-suggestion" key={company.id}>
          <Link to={companyPath(company)} aria-label={`Open ${company.name}`}>
            <CompanyLogo company={company} size={34} />
          </Link>
          <Link to={companyPath(company)} className="nw-suggestion-copy">
            <strong>{company.name}<ReferralBadge tier={company.referral_tier} compact/></strong>
            <small>{company.recommendation_reason || company.location}</small>
          </Link>
          {state && <Follow company={company} state={state} />}
        </div>
      ))}
      {!suggestions.length && (
        <p className="nw-muted">
          Explore the directory to find more companies.
        </p>
      )}
      <Link to="/providers" className="nw-text">
        Find a company <ArrowUpRight size={15} />
      </Link>
      {state?.error && (
        <p className="nw-error" role="alert">
          {state.error}
        </p>
      )}
    </section>
  );
}

// IntersectionObserver accounts for both the viewport and the carousel's clip.
// Cards off to the side are not counted as seen just because the module loaded.
function useVisibleRecommendation(
  target: RefObject<HTMLElement | null>,
  enabled: boolean,
  record: (eventId: string) => Promise<void>,
  threshold: number,
) {
  const event = useRef(crypto.randomUUID());
  const recorded = useRef(false);
  const callback = useRef(record);
  callback.current = record;
  useEffect(() => {
    if (!enabled || !target.current || recorded.current) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let visible = false;
    let pending = false;
    const cancel = () => {
      clearTimeout(timer);
      timer = undefined;
    };
    const schedule = () => {
      cancel();
      if (
        visible &&
        document.visibilityState === "visible" &&
        !recorded.current &&
        !pending
      ) {
        timer = setTimeout(async () => {
          pending = true;
          try {
            await callback.current(event.current);
            recorded.current = true;
          } catch {
            /* A failed metric must never interrupt reading. Retry on re-entry. */
          } finally {
            pending = false;
          }
        }, 1200);
      }
    };
    const observer = new IntersectionObserver(
      ([entry]) => {
        visible = entry.intersectionRatio >= threshold;
        schedule();
      },
      { threshold: [0, threshold] },
    );
    observer.observe(target.current);
    document.addEventListener("visibilitychange", schedule);
    return () => {
      cancel();
      observer.disconnect();
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [enabled, target, threshold]);
}

function RecommendationCard({
  company,
  state,
}: {
  company: NetworkCompany;
  state: RecommendationState;
}) {
  const card = useRef<HTMLElement>(null);
  const reason = company.recommendation_reason || company.location || "";
  const detail = reason.includes(" · serves ")
    ? `Serves ${reason.split(" · serves ")[1]}`
    : reason.includes(" · based in ")
      ? `Based in ${reason.split(" · based in ")[1]}`
      : reason === "Relevant to your open project needs"
        ? "Matches your project needs"
        : reason === "Similar to companies you follow"
          ? "Similar to your follows"
          : reason.replace(" · relevant to your company", "");
  useVisibleRecommendation(
    card,
    !state.hidden,
    (id) => state.view(id, [company.id]),
    0.65,
  );
  return (
    <article
      ref={card}
      className="nw-recommend-card"
      data-company-id={company.id}
    >
      <button
        className="nw-icon nw-recommend-dismiss"
        aria-label={`Not interested in ${company.name}`}
        title="Not interested"
        disabled={state.busy.includes(company.id)}
        onClick={() => void state.dismiss(company.id)}
      >
        <X size={14} />
      </button>
      <Link
        className="nw-recommend-identity"
        to={companyPath(company)}
        title={
          !company.on_colabb
            ? "Directory profile. Updates appear when their team joins."
            : undefined
        }
      >
        <CompanyLogo company={company} size={44} />
        <strong>{company.name}<ReferralBadge tier={company.referral_tier} compact/></strong>
      </Link>
      <p className="nw-recommend-reason">{detail}</p>
      <Follow company={company} state={state} fromFeed />
    </article>
  );
}

export function FeedCompanyRecommendations() {
  const state = useContext(Recommendations);
  const [allowed] = useState(() => !!state?.policy?.eligible && !state.exposed);
  const section = useRef<HTMLElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const cards = (state?.feed || [])
    .filter((c) => !state?.dismissed.includes(c.id))
    .slice(0, 8);
  const ids = cards.map((c) => c.id).join(",");
  const handledFollow = useRef(state?.lastFeedFollow);
  const [range, setRange] = useState({
    first: 1,
    last: 2,
    atStart: true,
    atEnd: false,
  });
  useVisibleRecommendation(
    section,
    allowed && !state?.hidden && !!cards.length,
    async (id) => {
      await state?.expose(id, []);
    },
    0.5,
  );
  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      const visible = [...el.children].flatMap((child, i) => {
        const r = child.getBoundingClientRect();
        return Math.min(r.right, rect.right) - Math.max(r.left, rect.left) >
          r.width * 0.65
          ? [i + 1]
          : [];
      });
      setRange({
        first: visible[0] || 1,
        last: visible.at(-1) || 1,
        atStart: el.scrollLeft < 2,
        atEnd: el.scrollLeft + el.clientWidth >= el.scrollWidth - 2,
      });
    };
    measure();
    el.addEventListener("scroll", measure, { passive: true });
    const resize = new ResizeObserver(measure);
    resize.observe(el);
    return () => {
      el.removeEventListener("scroll", measure);
      resize.disconnect();
    };
  }, [ids, state?.hidden]);
  useEffect(() => {
    const followed = state?.lastFeedFollow;
    if (!followed || followed === handledFollow.current) return;
    handledFollow.current = followed;
    const el = track.current;
    if (!el || state.hidden) return;
    const rect = el.getBoundingClientRect();
    const children = [...el.children] as HTMLElement[];
    const visible = children.filter((child) => {
      const r = child.getBoundingClientRect();
      return (
        Math.min(r.right, rect.right) - Math.max(r.left, rect.left) >
        r.width * 0.65
      );
    });
    // Advance only after a successful follow completes the visible group.
    // Returning to followed cards or resizing the viewport must not move it.
    if (
      !visible.some((child) => child.dataset.companyId === followed) ||
      visible.some(
        (child) => !state.following.includes(child.dataset.companyId!),
      )
    )
      return;
    const next = children
      .slice(children.indexOf(visible.at(-1)!) + 1)
      .find((child) => !state.following.includes(child.dataset.companyId!));
    if (!next) return;
    const start = el.scrollLeft;
    const width = el.clientWidth;
    const timer = window.setTimeout(() => {
      const current = el.getBoundingClientRect();
      if (
        document.hidden ||
        Math.abs(el.scrollLeft - start) > 2 ||
        el.clientWidth !== width ||
        Math.min(current.bottom, innerHeight) - Math.max(current.top, 0) <
          current.height * 0.5
      )
        return;
      // Keep keyboard focus within the visible carousel after its button moves.
      if (visible.some((child) => child.contains(document.activeElement)))
        el.focus({ preventScroll: true });
      el.scrollTo({
        left: start + next.getBoundingClientRect().left - current.left,
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "instant"
          : "smooth",
      });
    }, 450);
    const cancel = () => window.clearTimeout(timer);
    const parent = section.current;
    for (const event of ["pointerdown", "wheel", "keydown"])
      parent?.addEventListener(event, cancel, { passive: true });
    return () => {
      cancel();
      for (const event of ["pointerdown", "wheel", "keydown"])
        parent?.removeEventListener(event, cancel);
    };
  }, [state?.lastFeedFollow, state?.following, state?.hidden, ids]);
  function slide(direction: number) {
    const el = track.current;
    if (!el) return;
    const first = el.firstElementChild as HTMLElement | null;
    const step =
      (first?.getBoundingClientRect().width || el.clientWidth) +
      parseFloat(getComputedStyle(el).gap || "0");
    el.scrollBy({
      left:
        direction * step * Math.max(1, Math.floor((el.clientWidth + 2) / step)),
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  }
  if (!state || !allowed || state.hidden || !cards.length) return null;
  return (
    <section
      ref={section}
      className="nw-panel nw-feed-recommendations"
      aria-label="Recommended companies"
      aria-roledescription="carousel"
    >
      <header>
        <h2>{state.heading.title}</h2>
        <button
          className="nw-icon"
          aria-label="Show fewer company suggestions"
          title="Show fewer suggestions"
          onClick={() => void state.hide()}
        >
          <X size={17} />
        </button>
      </header>
      <div
        ref={track}
        className="nw-recommend-cards"
        tabIndex={0}
        aria-label="Suggested companies"
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget) return;
          if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            event.preventDefault();
            slide(event.key === "ArrowLeft" ? -1 : 1);
          }
        }}
      >
        {cards.map((company) => (
          <RecommendationCard
            key={company.id}
            company={company}
            state={state}
          />
        ))}
      </div>
      <div className="nw-recommend-navigation">
        <span aria-live="polite" aria-atomic="true">
          {range.first === range.last
            ? range.first
            : `${range.first}–${range.last}`}{" "}
          of {cards.length}
        </span>
        <div>
          <button
            className="nw-icon"
            aria-label="Previous companies"
            disabled={range.atStart}
            onClick={() => slide(-1)}
          >
            <ChevronLeft size={17} />
          </button>
          <button
            className="nw-icon"
            aria-label="Next companies"
            disabled={range.atEnd}
            onClick={() => slide(1)}
          >
            <ChevronRight size={17} />
          </button>
        </div>
      </div>
      {state.error && (
        <p className="nw-error" role="alert">
          {state.error}
        </p>
      )}
    </section>
  );
}
