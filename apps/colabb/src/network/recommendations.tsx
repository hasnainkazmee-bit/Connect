import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, Check, Plus, X } from "lucide-react";
import { CompanyLogo, companyPath } from "./common";
import { networkApi, networkError, networkPost } from "./client";
import type { NetworkBootstrap, NetworkCompany } from "./types";

type RecommendationState = {
  pool: NetworkCompany[];
  feed: NetworkCompany[];
  following: string[];
  dismissed: string[];
  busy: string[];
  error: string;
  exposed: boolean;
  hidden: boolean;
  policy: NetworkBootstrap["recommendation_policy"];
  follow: (company: NetworkCompany, fromFeed?: boolean) => Promise<void>;
  dismiss: (id: string) => Promise<void>;
  hide: () => Promise<void>;
  expose: (eventId: string, ids: string[]) => Promise<void>;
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
  const [following, setFollowing] = useState(bootstrap.following_company_ids);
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
    });
    if (mounted.current) setExposed(true);
  }
  return (
    <Recommendations.Provider
      value={{
        pool,
        feed,
        policy,
        following,
        dismissed,
        busy,
        error,
        exposed,
        hidden,
        follow,
        dismiss,
        hide,
        expose,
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
            <strong>{company.name}</strong>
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

export function FeedCompanyRecommendations() {
  const state = useContext(Recommendations);
  const [allowed] = useState(() => !!state?.policy?.eligible && !state.exposed);
  const section = useRef<HTMLElement>(null);
  const event = useRef(crypto.randomUUID());
  const recorded = useRef(false);
  const cards = (state?.feed || [])
    .filter((c) => !state?.dismissed.includes(c.id))
    .slice(0, 2);
  const ids = cards.map((c) => c.id).join(",");
  const expose = useRef(state?.expose);
  expose.current = state?.expose;
  useEffect(() => {
    if (!allowed || !section.current || !ids || recorded.current) return;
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
            await expose.current?.(event.current, ids.split(","));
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
        visible = entry.intersectionRatio >= 0.5;
        schedule();
      },
      { threshold: [0, 0.5] },
    );
    observer.observe(section.current);
    document.addEventListener("visibilitychange", schedule);
    return () => {
      cancel();
      observer.disconnect();
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [allowed, ids]);
  if (!state || !allowed || state.hidden || !cards.length) return null;
  return (
    <section
      ref={section}
      className="nw-panel nw-feed-recommendations"
      aria-label="Recommended companies"
    >
      <header>
        <div>
          <span className="nw-recommend-eyebrow">Build your network</span>
          <h2>Good companies to know</h2>
          <p>Based on your company’s work and interests.</p>
        </div>
        <button
          className="nw-icon"
          aria-label="Show fewer company suggestions"
          title="Show fewer suggestions"
          onClick={() => void state.hide()}
        >
          <X size={17} />
        </button>
      </header>
      <div className="nw-recommend-cards">
        {cards.map((company) => (
          <article className="nw-recommend-card" key={company.id}>
            <button
              className="nw-icon nw-recommend-dismiss"
              aria-label={`Not interested in ${company.name}`}
              title="Not interested"
              disabled={state.busy.includes(company.id)}
              onClick={() => void state.dismiss(company.id)}
            >
              <X size={14} />
            </button>
            <Link className="nw-recommend-identity" to={companyPath(company)}>
              <CompanyLogo company={company} size={48} />
              <strong>{company.name}</strong>
            </Link>
            <span className="nw-recommend-type">
              {company.type || "Solar industry"}
              {!company.on_colabb && <span> · Directory profile</span>}
            </span>
            <p className="nw-recommend-reason">
              {company.recommendation_reason || company.location}
            </p>
            <Follow company={company} state={state} fromFeed />
          </article>
        ))}
      </div>
      <footer>
        <span>
          {cards.some((c) => !c.on_colabb)
            ? "Follow now. See their updates when their team joins."
            : "Stay connected to their work, news and ideas."}
        </span>
        <Link to="/providers">
          Explore companies <ArrowUpRight size={13} />
        </Link>
      </footer>
      {state.error && (
        <p className="nw-error" role="alert">
          {state.error}
        </p>
      )}
    </section>
  );
}
