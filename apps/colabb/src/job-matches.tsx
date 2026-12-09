import { OnColabbMark } from "./on-colabb-mark";
import "./brand/matching.css";
import "./brand/work-approved.css";
import { useEffect, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BriefcaseBusiness,
  Check,
  CircleCheck,
  CircleHelp,
  CircleMinus,
  ChevronDown,
  MapPin,
  Pencil,
  MessageCircle,
  Send,
  Users,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { api, post } from "./api";
import { useApp } from "./context";
import { matchFit, type Match, type Matches } from "./match-fit";
import { MatchCompanyLogo } from "./match-company-logo";

export type MatchingPreferences = {
  kind: string;
  categoryId: string;
  countryCode: string;
  stateCode: string;
  city?: string;
  sector?: string;
  systemType?: string;
  delivery?: string;
  preferredCredentials: { title: string; scope: string }[];
  preferAvailable: boolean;
  preferLocal?: boolean;
  preferredStart?: string;
};
export const emptyMatching: MatchingPreferences = {
  kind: "service",
  categoryId: "",
  countryCode: "US",
  stateCode: "",
  preferredCredentials: [],
  preferAvailable: true,
  preferLocal: true,
};
export const tradeService: Record<string, string> = {
  installation: "solar-installation",
  crew: "crew-supply",
  electrical: "electrical",
  roofing: "roofing",
  service: "solar-maintenance",
  design: "solar-design",
  permitting: "permitting",
  inspection: "inspection",
  equipment: "equipment-supply",
  logistics: "logistics",
};
const states =
  "AL|Alabama;AK|Alaska;AZ|Arizona;AR|Arkansas;CA|California;CO|Colorado;CT|Connecticut;DE|Delaware;DC|District of Columbia;FL|Florida;GA|Georgia;HI|Hawaii;ID|Idaho;IL|Illinois;IN|Indiana;IA|Iowa;KS|Kansas;KY|Kentucky;LA|Louisiana;ME|Maine;MD|Maryland;MA|Massachusetts;MI|Michigan;MN|Minnesota;MS|Mississippi;MO|Missouri;MT|Montana;NE|Nebraska;NV|Nevada;NH|New Hampshire;NJ|New Jersey;NM|New Mexico;NY|New York;NC|North Carolina;ND|North Dakota;OH|Ohio;OK|Oklahoma;OR|Oregon;PA|Pennsylvania;RI|Rhode Island;SC|South Carolina;SD|South Dakota;TN|Tennessee;TX|Texas;UT|Utah;VT|Vermont;VA|Virginia;WA|Washington;WV|West Virginia;WI|Wisconsin;WY|Wyoming;AS|American Samoa;GU|Guam;MP|Northern Mariana Islands;PR|Puerto Rico;VI|US Virgin Islands";
const provinces =
  "AB|Alberta;BC|British Columbia;MB|Manitoba;NB|New Brunswick;NL|Newfoundland and Labrador;NS|Nova Scotia;NT|Northwest Territories;NU|Nunavut;ON|Ontario;PE|Prince Edward Island;QC|Quebec;SK|Saskatchewan;YT|Yukon";
type Taxonomy = {
  categories: { kind: string; id: string; label: string }[];
  credentials: { title: string; scope: string }[];
};
export function MatchingFields({
  value,
  onChange,
}: {
  value: MatchingPreferences;
  onChange: (v: MatchingPreferences) => void;
}) {
  const [taxonomy, setTaxonomy] = useState<Taxonomy | null>(null),
    [error, setError] = useState("");
  useEffect(() => {
    const c = new AbortController();
    api<Taxonomy>("/jobs/provider-taxonomy", { signal: c.signal })
      .then(setTaxonomy)
      .catch((e) => {
        if (!c.signal.aborted) setError(e.message);
      });
    return () => c.abort();
  }, []);
  const set = (fields: Partial<MatchingPreferences>) =>
    onChange({ ...value, ...fields });
  return (
    <section
      className="matching-fields"
      aria-labelledby="matching-fields-heading"
    >
      <div>
        <SlidersHorizontal size={19} />
        <h2 id="matching-fields-heading">Find the right companies</h2>
      </div>
      <p>
        Choose the service and area. You’ll see company matches after
        publishing.
      </p>
      {error && <p role="alert">{error}</p>}
      <div className="jobs-fields-two">
        <label>
          Service or product
          <select
            aria-label="Service or product to match"
            value={value.categoryId ? `${value.kind}:${value.categoryId}` : ""}
            onChange={(e) => {
              const [kind, categoryId] = e.target.value.split(":");
              set({
                kind: kind || "service",
                categoryId: categoryId || "",
                delivery: undefined,
                systemType: undefined,
              });
            }}
          >
            <option value="">Choose a service or product</option>
            {!taxonomy && value.categoryId && (
              <option value={`${value.kind}:${value.categoryId}`}>
                Loading services…
              </option>
            )}
            {["service", "product"].map((kind) => (
              <optgroup
                key={kind}
                label={kind === "service" ? "Services" : "Products & equipment"}
              >
                {taxonomy?.categories
                  .filter((c) => c.kind === kind)
                  .map((c) => (
                    <option key={c.id} value={`${kind}:${c.id}`}>
                      {c.label}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
        </label>
        <label>
          Country
          <select
            aria-label="Matching country"
            value={value.countryCode}
            onChange={(e) =>
              set({ countryCode: e.target.value, stateCode: "" })
            }
          >
            <option value="US">United States</option>
            <option value="CA">Canada</option>
          </select>
        </label>
        <label>
          {value.countryCode === "US" ? "State" : "Province or territory"}
          <select
            aria-label="Matching state or province"
            required={!!value.categoryId}
            value={value.stateCode}
            onChange={(e) => set({ stateCode: e.target.value })}
          >
            <option value="">Choose the job’s state or province</option>
            {(value.countryCode === "US" ? states : provinces)
              .split(";")
              .map((s) => {
                const [code, name] = s.split("|");
                return (
                  <option key={code} value={code}>
                    {name}
                  </option>
                );
              })}
          </select>
        </label>
        <label>
          <span>
            System type <small className="field-optional">(optional)</small>
          </span>
          <select
            aria-label="System type to match"
            value={value.systemType || ""}
            onChange={(e) => set({ systemType: e.target.value || undefined })}
          >
            <option value="">Any system</option>
            {[
              ["rooftop", "Rooftop"],
              ["ground-mount", "Ground mount"],
              ["carport", "Carport"],
              ["tracking", "Tracking"],
              ["fixed-tilt", "Fixed tilt"],
            ].map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <details>
        <summary>
          Company preferences <span>Optional</span>
        </summary>
        <div className="matching-preferences">
          {value.kind === "service" && (
            <label>
              How should the work be delivered?
              <select
                aria-label="Delivery preference"
                value={value.delivery || ""}
                onChange={(e) => set({ delivery: e.target.value || undefined })}
              >
                <option value="">Any approach</option>
                <option value="turnkey">Complete installation / turnkey</option>
                <option value="labor-only">Labor only</option>
                <option value="specialist-service">Specialist service</option>
                <option value="contract-staff">Contract staff</option>
                <option value="advisory">Advice or consulting</option>
                <option value="managed-project">Project management</option>
                <option value="supply">Supply</option>
              </select>
            </label>
          )}
          <label>
            Preferred certifications
            <select
              aria-label="Add preferred certification"
              value=""
              disabled={value.preferredCredentials.length >= 8}
              onChange={(e) => {
                const c = taxonomy?.credentials[Number(e.target.value)];
                if (
                  c &&
                  !value.preferredCredentials.some(
                    (v) => v.title === c.title && v.scope === c.scope,
                  )
                )
                  set({
                    preferredCredentials: [...value.preferredCredentials, c],
                  });
              }}
            >
              <option value="">Add a certification</option>
              {taxonomy?.credentials.map((c, i) => (
                <option key={c.title + c.scope} value={i}>
                  {c.title}
                  {c.scope === "personnel"
                    ? " · Personnel"
                    : c.scope === "product"
                      ? " · Product"
                      : ""}
                </option>
              ))}
            </select>
          </label>
          {!!value.preferredCredentials.length && (
            <div className="match-preference-tags">
              {value.preferredCredentials.map((c, i) => (
                <button
                  key={c.title + c.scope}
                  type="button"
                  onClick={() =>
                    set({
                      preferredCredentials: value.preferredCredentials.filter(
                        (_, n) => n !== i,
                      ),
                    })
                  }
                >
                  {c.title}
                  <X size={14} />
                  <span className="sr-only">Remove</span>
                </button>
              ))}
            </div>
          )}
          <p className="job-muted">
            These preferences help order results. You can still consider
            companies without them.
          </p>
          {value.kind === "service" && (
            <label className="match-checkbox">
              <input
                type="checkbox"
                checked={value.preferLocal !== false}
                onChange={(e) => set({ preferLocal: e.target.checked })}
              />
              Prioritize companies based in the job’s state or province
            </label>
          )}
          {value.kind === "service" && (
            <label className="match-checkbox">
              <input
                type="checkbox"
                checked={value.preferAvailable}
                onChange={(e) => set({ preferAvailable: e.target.checked })}
              />
              Prioritize companies with recently confirmed availability
            </label>
          )}
        </div>
      </details>
    </section>
  );
}
function readableReason(reason: string, location: string) {
  if (reason === "Serves the job location") return `Serves ${location}`;
  if (reason === "Based in the job’s state or province")
    return "Based in your state or province";
  const labels: Record<string, string> = {
    "commercial experience": "Commercial projects",
    "residential experience": "Residential projects",
    "industrial experience": "Industrial projects",
    "utility experience": "Utility-scale projects",
    "turnkey work": "Complete installation",
    "labor-only work": "Labor only",
    "specialist-service work": "Specialist service",
    "Accepting work": "Accepting new work",
  };
  return (
    labels[reason] ||
    reason.charAt(0).toUpperCase() + reason.slice(1).replaceAll("-", " ")
  );
}
function MatchRow({
  match,
  data,
  page,
  section,
  admin,
  inviting,
  onInvite,
  inviteError,
}: {
  match: Match;
  data: Matches;
  page: number;
  section: string;
  admin: boolean;
  inviting: string[];
  onInvite: (ids: string[]) => void;
  inviteError?: string;
}) {
  const c = match.company;
  const existing = data.conversationCompanyIds?.includes(c.id);
  const invited = data.invitedCompanyIds?.includes(c.id);
  const canStart =
    admin &&
    data.job.status === "open" &&
    (!data.job.quote_deadline ||
      new Date(data.job.quote_deadline).getTime() > Date.now());
  const canMessage = c.claimed && (existing || invited || canStart);
  const canInvite = c.claimed && canStart && !invited;
  const sending = inviting.includes(c.id);
  const returnView = section === "matches" ? "matches" : "confirmation";
  const profile = `/jobs/companies/${c.username || c.slug}?back=${data.job.id}&from=matches&matchPage=${page}&matchView=${returnView}`;
  const conversation = `/jobs/inbox?${new URLSearchParams({ job: data.job.id, provider: c.id, from: "matches", matchPage: String(page), matchView: returnView })}`;
  const fit = matchFit(match, data);
  const offering = match.offerings[0];
  const StatusIcon = match.eligible ? CircleCheck : CircleHelp;
  return (
    <article className="aw-card aw-match-card" aria-label={c.name}>
      <div className="aw-match-company">
        <div className="aw-match-identity">
          <MatchCompanyLogo src={c.logo_url || ""} name={c.name} />
          <div>
            <Link to={profile}>
              <h2>{c.name}</h2>
            </Link>
            {c.location && (
              <p>
                <MapPin size={14} />
                {c.location}
              </p>
            )}
            {c.claimed ? (
              <span className="aw-member-label">
                <OnColabbMark size={17} />
                On Colabb
              </span>
            ) : (
              <span className="aw-muted">Company directory profile</span>
            )}
          </div>
        </div>
        <span className="aw-match-fit">
          <StatusIcon size={17} />
          {fit.heading}
        </span>
      </div>
      <div className="aw-match-reasons">
        {offering && (
          <strong>{offering.offering.detail || offering.offering.title}</strong>
        )}
        <ul>
          {fit.facts.map((fact) => {
            const FactIcon =
              fact.state === "matched"
                ? CircleCheck
                : fact.state === "unavailable"
                  ? CircleMinus
                  : CircleHelp;
            return (
              <li key={fact.key}>
                <FactIcon size={17} />
                <span>
                  {fact.value}
                  {fact.detail && <small>{fact.detail}</small>}
                </span>
              </li>
            );
          })}
        </ul>
      </div>
      <div className="aw-match-actions">
        {canInvite ? (
          <button
            className="aw-button aw-primary"
            disabled={inviting.length > 0}
            onClick={() => onInvite([c.id])}
          >
            {sending ? "Sending invite…" : "Invite to Quote"}
          </button>
        ) : invited ? (
          <span className="aw-button aw-invited">
            <Check size={17} />
            Invited to Quote
          </span>
        ) : (
          <p className="aw-fine">
            {!c.claimed
              ? "View their profile for contact details."
              : !admin
                ? "A company admin can invite them to quote."
                : "This job is no longer accepting quotes."}
          </p>
        )}
        <Link className="aw-button" to={profile}>
          View company <ArrowUpRight size={15} />
        </Link>
        {canMessage && (existing || invited) && (
          <Link className="aw-text-link" to={conversation}>
            <MessageCircle size={16} />
            Message
          </Link>
        )}
      </div>
      {inviteError && (
        <p className="aw-match-error" role="alert">
          {inviteError}
        </p>
      )}
      {!!offering?.sources.length && (
        <details className="aw-match-evidence">
          <summary>
            Sources & match details <ChevronDown size={15} />
          </summary>
          <p>{fit.summary}</p>
          <div>
            {offering.sources.map((source) => (
              <a
                key={source.url}
                href={source.url}
                target="_blank"
                rel="noreferrer"
              >
                {source.title || "Company website"}
                <ArrowUpRight size={14} />
              </a>
            ))}
          </div>
        </details>
      )}
    </article>
  );
}

export function JobMatchesPage() {
  const { id } = useParams();
  const { company, admin, session, signIn, setJobSection } = useApp();
  const [params, setParams] = useSearchParams();
  const requestedPage = Number(params.get("page") || 1);
  const page =
    Number.isInteger(requestedPage) &&
    requestedPage > 0 &&
    requestedPage <= 10000
      ? requestedPage
      : 1;
  const [data, setData] = useState<Matches | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [inviting, setInviting] = useState<string[]>([]);
  const [inviteError, setInviteError] = useState<{
    ids: string[];
    message: string;
  } | null>(null);
  const [invitationNotice, setInvitationNotice] = useState("");
  const inviteLock = useRef(false);
  const scope = `${id}:${company?.id}`;
  const currentScope = useRef(scope);
  currentScope.current = scope;
  const section =
    params.get("view") === "confirmation" ||
    (data?.totalMatches === 0 && !!data.totalNeedsConfirmation)
      ? "needsConfirmation"
      : "matches";
  const setPage = (nextPage: number) => {
    const next = new URLSearchParams(params);
    next.set("view", section === "matches" ? "matches" : "confirmation");
    nextPage > 1 ? next.set("page", String(nextPage)) : next.delete("page");
    setParams(next);
  };
  const selectSection = (key: string) => {
    const next = new URLSearchParams(params);
    next.set("view", key === "matches" ? "matches" : "confirmation");
    next.delete("page");
    setParams(next);
  };
  useEffect(() => {
    setJobSection("mine");
    return () => setJobSection(null);
  }, [setJobSection]);
  useEffect(() => {
    setData(null);
    setInviting([]);
    setInviteError(null);
    setInvitationNotice("");
    inviteLock.current = false;
  }, [id, company?.id]);
  const invite = async (companyIds: string[]) => {
    if (!id || !data || !admin || inviteLock.current || !companyIds.length)
      return;
    inviteLock.current = true;
    setInviting(companyIds);
    setInviteError(null);
    setInvitationNotice("");
    const requestScope = scope;
    try {
      const result = await post<{ invitedCompanyIds: string[] }>(
        `/jobs/${id}/invite`,
        { companyIds },
      );
      if (currentScope.current !== requestScope) return;
      setData(
        (previous) =>
          previous && {
            ...previous,
            invitedCompanyIds: result.invitedCompanyIds,
          },
      );
      const sent = companyIds.filter((companyId) =>
        result.invitedCompanyIds.includes(companyId),
      );
      const missing = companyIds.filter(
        (companyId) => !result.invitedCompanyIds.includes(companyId),
      );
      if (sent.length)
        setInvitationNotice(
          `${sent.length === 1 ? "Invitation sent" : `${sent.length} invitations sent`}. You can compare quotes on your job as they arrive.`,
        );
      if (missing.length)
        setInviteError({
          ids: missing,
          message:
            "Some companies could not be invited. Refresh the matches to check their availability on Colabb.",
        });
    } catch (error) {
      if (currentScope.current !== requestScope) return;
      setInviteError({ ids: companyIds, message: (error as Error).message });
      // A timed-out request may have sent an invitation. Read persisted state
      // before offering another attempt; the API also deduplicates retries.
      try {
        const latest = await api<Matches>(`/jobs/${id}/matches?page=${page}`);
        if (currentScope.current === requestScope)
          setData(
            (previous) =>
              previous && {
                ...previous,
                job: latest.job,
                invitedCompanyIds: latest.invitedCompanyIds,
                conversationCompanyIds: latest.conversationCompanyIds,
              },
          );
      } catch {
        /* Keep the original error and the current results visible. */
      }
    } finally {
      if (currentScope.current === requestScope) {
        setInviting([]);
        inviteLock.current = false;
      }
    }
  };
  useEffect(() => {
    if (!company) return;
    const controller = new AbortController();
    setError("");
    setLoading(true);
    api<Matches>(`/jobs/${id}/matches?page=${page}`, {
      signal: controller.signal,
    })
      .then((value) => {
        if (!controller.signal.aborted) {
          setData(value);
          setLoading(false);
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) {
          setError(e.message);
          setLoading(false);
        }
      });
    return () => controller.abort();
  }, [id, company?.id, page, retry]);
  if (!company)
    return (
      <div className="approved-work aw-match-page">
        <section className="aw-card aw-empty">
          <BriefcaseBusiness size={28} />
          <h1>Find companies for your job</h1>
          <p>
            {session.user
              ? "Switch to the company that posted this job to see its matches."
              : "Sign in to see companies for your job and invite them to quote."}
          </p>
          {!session.user && (
            <button
              className="aw-button aw-primary"
              onClick={() => signIn(undefined, "login")}
            >
              Sign in
            </button>
          )}
        </section>
      </div>
    );
  const items = data?.[section] || [];
  const total =
    section === "matches"
      ? data?.totalMatches || 0
      : data?.totalNeedsConfirmation || 0;
  const pageSize = data?.pageSize || 12;
  const invitationsOpen =
    admin &&
    data?.job.status === "open" &&
    (!data.job.quote_deadline ||
      new Date(data.job.quote_deadline).getTime() > Date.now());
  const matchedCompanies = (data?.matches || []).filter(
    (match) => match.eligible && match.company.claimed,
  );
  const inviteableIds = matchedCompanies
    .filter((match) => !data?.invitedCompanyIds?.includes(match.company.id))
    .map((match) => match.company.id);
  return (
    <div className="approved-work aw-match-page">
      <Link className="aw-back" to={`/jobs/${id}`}>
        <ArrowLeft size={17} />
        Back to job
      </Link>
      <div className="aw-match-layout">
        <section className="aw-match-main">
          <header className="aw-heading">
            <div>
              <h1>
                {data?.job.status === "open"
                  ? "Your job is live. Invite the right companies."
                  : "Companies for your job"}
              </h1>
              <p>
                {data?.job.title || "Match the work with the right experience."}
                {data?.job.location ? ` · ${data.job.location}` : ""}
              </p>
            </div>
          </header>
          <ol className="aw-stages" aria-label="Steps to hire a company">
            <li className="is-done">
              <span>
                <Check size={15} />
              </span>
              Matched companies
            </li>
            <li aria-current="step">
              <span>2</span>Invite to Quote
            </li>
            <li>
              <span>3</span>Compare quotes
            </li>
            <li>
              <span>4</span>Choose company
            </li>
          </ol>
          {invitationNotice && (
            <div className="match-invitation-notice" role="status">
              <Check size={19} />
              <p>{invitationNotice}</p>
              <Link to={`/jobs/${id}#received-quotes`}>
                View quotes <ArrowRight size={16} />
              </Link>
            </div>
          )}
          {inviteError && inviteError.ids.length > 1 && (
            <p className="match-invite-error" role="alert">
              {inviteError.message}
            </p>
          )}
          {error ? (
            <section className="aw-card aw-empty" role="alert">
              <h2>We couldn’t load these companies.</h2>
              <p>{error}</p>
              <button
                className="aw-button"
                onClick={() => setRetry((v) => v + 1)}
              >
                Try again
              </button>
            </section>
          ) : data && !data.configured ? (
            <section className="aw-card aw-empty">
              <h2>What kind of company do you need?</h2>
              <p>
                Add a service and state to your job. We’ll find companies that
                offer the work.
              </p>
              <Link
                className="aw-button aw-primary"
                to={data.canEdit ? `/jobs/${id}/edit` : "/providers"}
              >
                {data.canEdit ? "Add job preferences" : "Browse companies"}
                <ArrowRight size={17} />
              </Link>
            </section>
          ) : (
            <section
              className="aw-match-results"
              aria-label="Companies for your job"
              aria-busy={loading}
            >
              {data && (
                <div className="aw-match-results-heading">
                  <nav
                    aria-label="Company suggestions"
                    className="aw-tabs aw-match-tabs"
                  >
                    <button
                      aria-pressed={section === "matches"}
                      disabled={!data.totalMatches}
                      onClick={() => selectSection("matches")}
                    >
                      <CircleCheck size={18} />
                      <span>Service &amp; area match</span>
                      <b>{data.totalMatches || 0}</b>
                    </button>
                    <button
                      aria-pressed={section === "needsConfirmation"}
                      disabled={!data.totalNeedsConfirmation}
                      onClick={() => selectSection("needsConfirmation")}
                    >
                      <CircleHelp size={18} />
                      <span>Details to confirm</span>
                      <b>{data.totalNeedsConfirmation || 0}</b>
                    </button>
                  </nav>
                  <p className="aw-fine">
                    {section === "matches"
                      ? "Their listed services, service area and selected project details match your job. Check timing and capacity below."
                      : "These companies offer the work, but some job details are missing. Each card shows exactly what to ask."}{" "}
                    Companies on Colabb appear first.
                  </p>
                </div>
              )}
              {loading ? (
                <div className="match-loading" role="status">
                  <svg
                    className="colabb-match-motion"
                    viewBox="0 0 100 100"
                    aria-hidden="true"
                  >
                    <path
                      className="left"
                      fill="#ff6a00"
                      d="M10 29V71L46.373 50Z"
                    />
                    <path
                      className="right"
                      fill="#ff6a00"
                      d="M90 29V71L53.627 50Z"
                    />
                  </svg>
                  <h2>Finding the right fit.</h2>
                  <p>
                    Comparing services, coverage and the details of your job.
                  </p>
                </div>
              ) : items.length ? (
                <>
                  {section === "matches" &&
                    invitationsOpen &&
                    matchedCompanies.length > 0 && (
                      <section
                        className="aw-match-invite-group"
                        aria-label="Invite matched companies"
                      >
                        <div>
                          <h2>
                            {inviteableIds.length
                              ? "Ready to receive quotes?"
                              : "Your invitations are sent"}
                          </h2>
                          <p>
                            {inviteableIds.length
                              ? `Invite ${inviteableIds.length} matched ${inviteableIds.length === 1 ? "company" : "companies"} on Colabb${total > pageSize ? " on this page" : ""}. Already invited companies are skipped.`
                              : `All matched companies on Colabb${total > pageSize ? " on this page" : ""} have been invited. Compare their quotes as they arrive.`}
                          </p>
                        </div>
                        <button
                          className="aw-button aw-primary"
                          disabled={
                            !inviteableIds.length || inviting.length > 0
                          }
                          onClick={() => invite(inviteableIds)}
                        >
                          {inviteableIds.length ? (
                            <Users size={18} />
                          ) : (
                            <Check size={18} />
                          )}
                          {inviting.length > 0
                            ? "Sending invites…"
                            : inviteableIds.length
                              ? "Invite matched companies"
                              : "Companies invited"}
                          {inviteableIds.length > 0 && (
                            <span className="match-invite-count">
                              {inviteableIds.length}
                            </span>
                          )}
                        </button>
                      </section>
                    )}
                  <div className="aw-match-list">
                    {items.map((match) => (
                      <MatchRow
                        key={match.company.id}
                        match={match}
                        data={data!}
                        page={page}
                        section={section}
                        admin={admin}
                        inviting={inviting}
                        onInvite={invite}
                        inviteError={
                          inviteError?.ids.length === 1 &&
                          inviteError.ids[0] === match.company.id
                            ? inviteError.message
                            : undefined
                        }
                      />
                    ))}
                  </div>
                </>
              ) : (
                <div className="aw-card aw-empty">
                  <h2>
                    {page > 1
                      ? "You’ve reached the end of this list."
                      : "Let’s widen the search."}
                  </h2>
                  <p>
                    {page > 1
                      ? "Go back to the first page to see these companies."
                      : "Try another service or adjust the job’s location to find more companies."}
                  </p>
                  {page > 1 ? (
                    <button className="aw-button" onClick={() => setPage(1)}>
                      First page
                    </button>
                  ) : (
                    <Link
                      className="aw-button"
                      to={data?.canEdit ? `/jobs/${id}/edit` : "/providers"}
                    >
                      {data?.canEdit
                        ? "Edit job preferences"
                        : "Browse companies"}
                    </Link>
                  )}
                </div>
              )}
              {!loading && total > pageSize && (
                <nav
                  className="aw-pagination"
                  aria-label="Company result pages"
                >
                  <button
                    className="aw-button"
                    disabled={page === 1}
                    onClick={() => setPage(page - 1)}
                  >
                    Previous
                  </button>
                  <span>
                    {(page - 1) * pageSize + 1}–
                    {Math.min(page * pageSize, total)} of {total}
                  </span>
                  <button
                    className="aw-button"
                    disabled={page * pageSize >= total}
                    onClick={() => setPage(page + 1)}
                  >
                    Next
                  </button>
                </nav>
              )}
            </section>
          )}
        </section>
        {data && (
          <aside className="aw-match-sidebar">
            <section className="aw-card aw-job-summary">
              <span className="aw-eyebrow">Your job</span>
              <h2>{data.job.title || "Untitled job"}</h2>
              <p className="aw-meta">
                <span>
                  <MapPin size={16} />
                  {data.job.location || "Location to be agreed"}
                </span>
              </p>
              <dl>
                {data.job.start_window && (
                  <div>
                    <dt>Target start</dt>
                    <dd>{data.job.start_window}</dd>
                  </div>
                )}
                {data.job.system_size_kw != null && (
                  <div>
                    <dt>System size</dt>
                    <dd>{data.job.system_size_kw} kW</dd>
                  </div>
                )}
                {data.job.quote_deadline && (
                  <div>
                    <dt>Quote deadline</dt>
                    <dd>
                      {new Date(data.job.quote_deadline).toLocaleDateString(
                        undefined,
                        { month: "short", day: "numeric", year: "numeric" },
                      )}
                    </dd>
                  </div>
                )}
                <div>
                  <dt>Companies invited</dt>
                  <dd>{data.invitedCompanyIds?.length || 0}</dd>
                </div>
              </dl>
              <Link className="aw-button" to={`/jobs/${id}#received-quotes`}>
                View quotes <ArrowRight size={16} />
              </Link>
              {data.canEdit && (
                <Link className="aw-text-link" to={`/jobs/${id}/edit`}>
                  <Pencil size={15} />
                  Edit job
                </Link>
              )}
            </section>
            <section className="aw-card aw-match-explainer">
              <CircleCheck size={23} />
              <h3>You choose after reviewing proposals.</h3>
              <p>
                An invitation lets a company review your job and send a quote.
                It does not assign the work.
              </p>
              <Link className="aw-text-link" to={`/jobs/${id}`}>
                Open job <ArrowRight size={16} />
              </Link>
            </section>
          </aside>
        )}
      </div>
    </div>
  );
}
