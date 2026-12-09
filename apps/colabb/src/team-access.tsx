import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  Building2,
  Check,
  Clock3,
  LoaderCircle,
  Search,
  UserRound,
} from "lucide-react";
import { api, post } from "./api";
import { useApp } from "./context";
import { Logo } from "./identity";
import { FormError, TeamManager, useAction } from "./management";
import type { Company, Session } from "./types";
import "./brand/team-access.css";

type Team = Company & {
  domain_match: boolean;
  member: boolean;
  invited: boolean;
  can_request: boolean;
  request_status: string | null;
};
type Request = Company & { request_id: string; status: string; created_at: string; message: string };
type TeamOptions = {
  companies: Team[];
  requests: Request[];
  email: string;
  domain: string | null;
};

export function CompanyAccessPicker({
  onCreate,
  onLeave,
}: {
  onCreate: (name: string) => void;
  onLeave?: () => void;
}) {
  const { session, setSession, refresh } = useApp();
  const navigate = useNavigate();
  const location = useLocation();
  const selectedCompany = new URLSearchParams(location.search).get("company");
  const [query, setQuery] = useState("");
  const [data, setData] = useState<TeamOptions | null>(null);
  const [loading, setLoading] = useState(true);
  const [version, setVersion] = useState(0);
  const [submitted, setSubmitted] = useState("");
  const task = useAction();
  useEffect(() => {
    let current = true;
    setLoading(true);
    api<TeamOptions>(
      "/onboarding/teams" +
        (submitted
          ? "?q=" + encodeURIComponent(submitted)
          : selectedCompany
            ? "?company=" + encodeURIComponent(selectedCompany)
            : ""),
    )
      .then((value) => {
        if (current) setData(value);
      })
      .catch((error) => {
        if (current) task.setError(error.message);
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [submitted, version, session.user?.id, selectedCompany]);
  useEffect(() => {
    if (!data?.requests.some((request) => request.status === "pending")) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) setVersion((value) => value + 1);
    }, 30000);
    return () => window.clearInterval(timer);
  }, [data?.requests]);
  async function openCompany(company: Team) {
    const next = company.member
      ? await post<Session>("/session/company", { companyId: company.id })
      : await post<Session>(
          "/join/" + (company.username || company.slug) + "/accept",
        );
    setSession(next);
    refresh();
    onLeave?.();
    navigate("/network");
  }
  async function browse() {
    setSession(await post<Session>("/onboarding/complete", { browse: true }));
    refresh();
    onLeave?.();
    navigate("/providers");
  }
  async function companyMode() {
    if (session.user?.account_type === "individual")
      setSession(await post<Session>("/account/company-mode"));
  }
  return (
    <div className="team-picker">
      <header className="account-heading">
        <span className="account-eyebrow">YOUR PLACE ON COLABB</span>
        <h1>Find your team.</h1>
        <p>
          Join the company you work with, create a company profile, or explore
          on your own.
        </p>
      </header>
      <form
        className="team-search"
        onSubmit={(e) => {
          e.preventDefault();
          setSubmitted(query.trim());
          setVersion((v) => v + 1);
          task.setError("");
        }}
      >
        <label className="sr-only" htmlFor="team-company-search">
          Company name
        </label>
        <Search size={19} />
        <input
          id="team-company-search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search your company"
          type="search"
          maxLength={120}
        />
        <button className="button" disabled={loading}>
          Search
        </button>
      </form>
      <FormError error={task.error} />
      {loading ? (
        <div className="team-loading" role="status">
          <LoaderCircle size={18} className="spin" />
          Finding companies…
        </div>
      ) : (
        <>
          {!submitted && data?.companies.some((c) => c.domain_match) && (
            <p className="team-match-note">
              Companies matching <strong>{data.email}</strong>
            </p>
          )}
          <div className="team-results">
            {data?.companies.map((company) => (
              <article className="team-result" key={company.id}>
                <div className="team-result-identity">
                  <Logo company={company} />
                  <div>
                    <h2>{company.name}</h2>
                    <p>
                      {company.type}
                      {company.location ? ` · ${company.location}` : ""}
                    </p>
                  </div>
                </div>
                <div className="team-result-action">
                  {company.member ? (
                    <>
                      <span className="team-status">
                        <Check size={15} />
                        You’re on this team
                      </span>
                      <button
                        className="button primary"
                        disabled={task.busy}
                        onClick={() =>
                          void task.run(() => openCompany(company))
                        }
                      >
                        Open team
                        <ArrowRight size={16} />
                      </button>
                    </>
                  ) : company.invited ? (
                    <>
                      <span className="team-status">You’ve been invited</span>
                      <button
                        className="button primary"
                        disabled={task.busy}
                        onClick={() =>
                          void task.run(() => openCompany(company))
                        }
                      >
                        Accept invitation
                        <ArrowRight size={16} />
                      </button>
                    </>
                  ) : company.request_status === "pending" ? (
                    <span className="team-status pending">
                      <Clock3 size={15} />
                      Waiting for approval
                    </span>
                  ) : company.listing_status === "unclaimed" ? (
                    <>
                      <small>This public profile hasn’t been claimed.</small>
                      <button
                        className="button"
                        disabled={task.busy}
                        onClick={() =>
                          void task.run(async () => {
                            await companyMode();
                            onLeave?.();
                            navigate(
                              "/claim/" + (company.username || company.slug),
                            );
                          })
                        }
                      >
                        Claim company
                      </button>
                    </>
                  ) : company.can_request ? (
                    <>
                      <small>
                        {company.request_status === "declined"
                          ? "Your last request was declined."
                          : "An owner or admin will approve your access."}
                      </small>
                      <button
                        className="button"
                        disabled={task.busy}
                        onClick={() =>
                          void task.run(async () => {
                            await post(
                              "/companies/" + company.id + "/join-requests",
                            );
                            setVersion((v) => v + 1);
                          })
                        }
                      >
                        Request to join
                        <ArrowRight size={16} />
                      </button>
                    </>
                  ) : (
                    <small>
                      Contact <Link to="/help">Colabb support</Link> for help
                      joining this company.
                    </small>
                  )}
                </div>
              </article>
            ))}
            {!data?.companies.length && (
              <div className="team-empty">
                <Building2 size={25} />
                <p>
                  {submitted
                    ? "No companies found. Try another name, or create your company below."
                    : "Search your company by name to find its team."}
                </p>
              </div>
            )}
          </div>
          {!!data?.requests.filter((r) => r.status === "pending").length && (
            <div className="team-pending">
              <h2>Your pending requests</h2>
              {data.requests
                .filter((r) => r.status === "pending")
                .map((request) => (
                  <div key={request.request_id}>
                    <span>
                      <strong>{request.name}</strong>
                      <small>
                        Sent {new Date(request.created_at).toLocaleDateString()} · Waiting for a company owner or admin. You can keep exploring while they review it.
                      </small>
                    </span>
                    <button
                      className="text-button"
                      disabled={task.busy}
                      onClick={() =>
                        void task.run(async () => {
                          await api(
                            "/team/join-requests/" + request.request_id,
                            { method: "DELETE" },
                          );
                          setVersion((v) => v + 1);
                        })
                      }
                    >
                      Cancel request
                    </button>
                  </div>
                ))}
            </div>
          )}
        </>
      )}
      <div className="team-alternatives">
        <button
          disabled={task.busy}
          onClick={() =>
            void task.run(async () => {
              await companyMode();
              onCreate(query.trim());
            })
          }
        >
          <Building2 size={20} />
          <span>
            <strong>Create a company</strong>
            <small>For a business that isn’t listed yet.</small>
          </span>
          <ArrowRight size={18} />
        </button>
        <button disabled={task.busy} onClick={() => void task.run(browse)}>
          <UserRound size={20} />
          <span>
            <strong>Continue on my own</strong>
            <small>
              Explore companies and jobs. You can join a team later.
            </small>
          </span>
          <ArrowRight size={18} />
        </button>
      </div>
    </div>
  );
}

export function TeamSettingsPage() {
  const { session, company, setSession, signIn, refresh } = useApp();
  const location = useLocation();
  const task = useAction();
  const target = new URLSearchParams(location.search).get("company");
  const targetCompany = session.companies.find((c) => c.id === target);
  const mismatch = !!target && target !== company?.id;
  return (
    <section className="team-settings-page">
      <Link className="text-button" to="/settings">
        ← Company settings
      </Link>
      {!session.user ? (
        <div className="team-standalone">
          <h1>Review team requests</h1>
          <p>Sign in to your company account to continue.</p>
          <button
            className="button primary"
            onClick={() => signIn(location.pathname + location.search, "login")}
          >
            Sign in
          </button>
        </div>
      ) : mismatch ? (
        <div className="team-standalone">
          <h1>
            {targetCompany
              ? `Switch to ${targetCompany.name}`
              : "You don’t have access to this company."}
          </h1>
          <FormError error={task.error} />
          {targetCompany && (
            <button
              className="button primary"
              disabled={task.busy}
              onClick={() =>
                void task.run(async () => {
                  setSession(
                    await post("/session/company", { companyId: target }),
                  );
                  refresh();
                })
              }
            >
              Open team settings
            </button>
          )}
        </div>
      ) : company && ["owner", "admin"].includes(company.role || "") ? (
        <>
          <h1>{company.name} team</h1>
          <TeamManager />
        </>
      ) : (
        <div className="team-standalone">
          <h1>Team settings are for owners and admins.</h1>
          <Link to="/join-company">Find or join a company</Link>
        </div>
      )}
    </section>
  );
}
