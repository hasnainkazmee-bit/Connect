import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowRight,
  Check,
  CheckCheck,
  Clock3,
  Mail,
  Send,
  Users,
  X,
  Copy,
  Link2,
  BadgeCheck,
} from "lucide-react";
import { useApp } from "./context";
import { api, post } from "./api";
import { FormError, useAction } from "./management";
import { ReferralBadge } from "./referral-badge";
import { ShareButton } from "./share-link";
import { ReferralSignup } from "./referral-signup";
import { ReferralCompanySuggestion } from "./referral-company-suggestion";
import type { Company } from "./types";
import "./brand/company-referrals.css";

type Invitation = {
  id: string;
  first_name: string;
  email: string;
  status: string;
  delivery: string;
  created_at: string;
  last_sent_at: string;
  send_count: number;
  source: "email" | "link";
  accepted_at?: string;
  invited_by_name: string;
  joined_company_name?: string;
  joined_company_slug?: string;
  suggested_company_name?: string;
};
type Dashboard = {
  referral_tier: string;
  referral_count: number;
  referral_visibility_until: string | null;
  items: Invitation[];
  contribution: { invited: number; onboarded: number };
  insights: null | {
    recommendation_views: number;
    recommendation_viewers: number;
    new_followers: number;
  };
};
const statusLabels: Record<string, string> = {
  invited: "Invited",
  joined: "Setting up",
  onboarded: "Onboarded",
  expired: "Expired",
  withdrawn: "Withdrawn",
  declined: "Declined",
};
const date = (s: string) =>
  new Date(s).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });

export function CompanyReferralsPage() {
  const { company, session } = useApp();
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  const [firstName, setFirstName] = useState("");
  const [email, setEmail] = useState("");
  const [suggestedCompany, setSuggestedCompany] = useState("");
  const [success, setSuccess] = useState("");
  const [filter, setFilter] = useState("all");
  const [shareLink, setShareLink] = useState("");
  const [shareError, setShareError] = useState("");
  const [copied, setCopied] = useState(false);
  const linkInput = useRef<HTMLInputElement>(null);
  const task = useAction();
  useEffect(() => {
    let current = true;
    setShareLink("");
    setShareError("");
    setCopied(false);
    if (company && session.user?.email_verified_at)
      void post<{ url: string }>("/referrals/share-link", {})
        .then((v) => {
          if (current) setShareLink(v.url);
        })
        .catch((e) => {
          if (current) setShareError(e.message);
        });
    return () => {
      current = false;
    };
  }, [company?.id, session.user?.id, session.user?.email_verified_at]);
  useEffect(() => {
    setData(null);
    setSuccess("");
    setError("");
    setEmail("");
    setSuggestedCompany("");
    setFirstName("");
  }, [company?.id]);
  useEffect(() => {
    if (!company || !session.user?.email_verified_at) return;
    const controller = new AbortController();
    const load = () =>
      api<Dashboard>("/referrals", { signal: controller.signal })
        .then((d) => {
          setData(d);
          setError("");
        })
        .catch((e) => {
          if (!controller.signal.aborted) setError(e.message);
        });
    void load();
    const timer = setInterval(() => {
      if (!document.hidden) void load();
    }, 30000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [company?.id, session.user?.email_verified_at, version]);
  const count = data?.referral_count || 0;
  const target = count >= 3 ? 10 : 3;
  const items =
    data?.items.filter(
      (i) =>
        filter === "all" ||
        (filter === "onboarded"
          ? i.status === "onboarded"
          : ["invited", "joined"].includes(i.status)),
    ) || [];
  return (
    <section className="referrals-page">
      <header className="referrals-heading">
        <div>
          <span className="referrals-eyebrow">
            <BadgeCheck size={17} /> BETTER CONNECTED
          </span>
          <h1>Get verified</h1>
          <p>
            Invite companies and people you’ve worked with to Colabb. Build your
            network. Earn more visibility for {company?.name}.
          </p>
        </div>
        <Link to="/settings/team" className="referrals-team-link">
          <Users size={15} />
          Invite a teammate instead
          <ArrowRight size={14} />
        </Link>
      </header>
      <FormError error={error} />
      <div className="referrals-top">
        <section className="referrals-card referrals-invite">
          <div className="referrals-section-heading">
            <span className="referrals-icon">
              <Send size={21} />
            </span>
            <div>
              <h2>Start with someone you know.</h2>
              <p>
                From {session.user?.name} at {company?.name}.
              </p>
            </div>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setSuccess("");
              const recipient = email;
              void task.run(async () => {
                await post("/referrals", {
                  firstName,
                  email,
                  suggestedCompanyId:
                    suggestedCompany && suggestedCompany !== "none"
                      ? suggestedCompany
                      : null,
                });
                setFirstName("");
                setEmail("");
                setSuggestedCompany("");
                setSuccess(`Invitation queued for ${recipient}.`);
                setVersion((v) => v + 1);
              });
            }}
          >
            <div className="referrals-fields">
              <label>
                First name
                <input
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  placeholder="Alex"
                  autoComplete="off"
                  required
                  maxLength={80}
                  disabled={task.busy}
                />
              </label>
              <label>
                Work email
                <input
                  type="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setSuggestedCompany("");
                  }}
                  placeholder="alex@company.com"
                  autoComplete="off"
                  required
                  maxLength={254}
                  disabled={task.busy}
                />
              </label>
            </div>
            <ReferralCompanySuggestion
              key={company?.id}
              email={email}
              value={suggestedCompany}
              onChange={setSuggestedCompany}
              disabled={task.busy}
            />
            <FormError error={task.error} />
            {success && (
              <p className="referrals-success" role="status">
                <Check size={16} />
                {success}
              </p>
            )}
            <button
              className="button primary"
              disabled={task.busy || !session.user?.email_verified_at}
            >
              {task.busy ? "Sending…" : "Send invitation"}
              <ArrowRight size={17} />
            </button>
          </form>
          <div className="referrals-share">
            <label htmlFor="referral-share-link">
              <Link2 size={15} /> Or share your personal link
            </label>
            <input
              id="referral-share-link"
              aria-label="Your referral link"
              ref={linkInput}
              readOnly
              value={shareLink}
              placeholder="Preparing your link…"
              onFocus={(e) => e.currentTarget.select()}
            />
            <div className="referrals-share-actions">
              <button
                type="button"
                className="button"
                disabled={!shareLink}
                onClick={() =>
                  void navigator.clipboard
                    .writeText(shareLink)
                    .then(() => {
                      setCopied(true);
                      setShareError("");
                    })
                    .catch(() => {
                      linkInput.current?.focus();
                      linkInput.current?.select();
                      setShareError("Copy the selected link to share it.");
                    })
                }
              >
                {copied ? <Check size={16} /> : <Copy size={16} />}{" "}
                {copied ? "Copied" : "Copy link"}
              </button>
              {shareLink && (
                <ShareButton
                  path={shareLink}
                  title={`${session.user?.name} from ${company?.name} invited you to Colabb`}
                />
              )}
            </div>
            <FormError error={shareError} />
          </div>
          <p className="referrals-note">
            Your invitations come from you and {company?.name}.
          </p>
        </section>
        <section className="referrals-card referrals-progress">
          <div className="referrals-progress-top">
            <span>{company?.name}’s progress</span>
            {data?.referral_tier !== "none" && (
              <ReferralBadge tier={data?.referral_tier} />
            )}
          </div>
          <div className="referrals-next-badge">
            <small>
              {count >= 10 ? "MILESTONE UNLOCKED" : "NEXT MILESTONE"}
            </small>
            <ReferralBadge tier={target === 3 ? "verified" : "platinum"} />
          </div>
          <div className="referrals-count">
            <strong>{count}</strong>
            <span>
              <b>/ {Math.max(target, count)}</b> companies onboarded
            </span>
          </div>
          {data?.contribution && (
            <p className="referrals-contribution">
              <Users size={15} /> One goal for your whole team. You’ve brought
              in {data.contribution.onboarded}.
            </p>
          )}
          <div
            className="referrals-meter"
            role="progressbar"
            aria-label="Companies onboarded"
            aria-valuenow={count}
            aria-valuemin={0}
            aria-valuemax={Math.max(target, count)}
          >
            <i style={{ width: Math.min(100, (count / target) * 100) + "%" }} />
          </div>
          <p>
            {count >= 10 ? (
              "Platinum unlocked. Keep growing your network."
            ) : (
              <>
                <strong>{target - count} more</strong> to unlock{" "}
                {target === 3 ? "your blue tick" : "Platinum Company"}.
              </>
            )}
          </p>
          <div className="referrals-milestones">
            <span className={count >= 3 ? "earned" : ""}>
              <CheckCheck size={16} />3 · Community verified
            </span>
            <span className={count >= 10 ? "earned" : ""}>
              <CheckCheck size={16} />
              10 · Platinum Company
            </span>
          </div>
          {data?.referral_visibility_until && (
            <small>
              Extra visibility{" "}
              {new Date(data.referral_visibility_until) > new Date()
                ? "active until"
                : "ended"}{" "}
              {date(data.referral_visibility_until)}. Your badge stays.
            </small>
          )}
        </section>
      </div>
      <div className="referrals-rewards" aria-label="Referral rewards">
        <section className="referrals-reward">
          <span className="referrals-reward-goal">3 COMPANIES</span>
          <ReferralBadge tier="verified" />
          <h2>A blue tick. More visibility.</h2>
          <ul>
            <li>A permanent blue tick on your profile and company cards.</li>
            <li>
              30 days of extra visibility in relevant company recommendations.
            </li>
            <li>Recognition for helping build the Colabb community.</li>
          </ul>
        </section>
        <section className="referrals-reward referrals-reward--platinum">
          <span className="referrals-reward-goal">10 COMPANIES</span>
          <ReferralBadge tier="platinum" />
          <h2>Go further with Platinum.</h2>
          <ul>
            <li>A lasting Platinum Company badge on your profile and cards.</li>
            <li>
              90 days of priority visibility, starting when you unlock Platinum.
            </li>
            <li>Twice the recommendation boost of the blue tier.</li>
            <li>
              90 days of directory priority among equally complete profiles.
            </li>
            <li>A lasting report of recommendation views and new followers.</li>
          </ul>
        </section>
      </div>
      {data?.insights && (
        <section className="referrals-card referrals-insights">
          <div className="referrals-activity-heading">
            <h2>Your visibility</h2>
            <span>Last 30 days</span>
          </div>
          <div className="referrals-insight-grid">
            <div>
              <strong>
                {data.insights.recommendation_views.toLocaleString()}
              </strong>
              <span>Recommendation views</span>
            </div>
            <div>
              <strong>
                {data.insights.recommendation_viewers.toLocaleString()}
              </strong>
              <span>People reached</span>
            </div>
            <div>
              <strong>{data.insights.new_followers.toLocaleString()}</strong>
              <span>New followers</span>
            </div>
          </div>
          <p className="referrals-note">
            Views count visible recommendation cards. People reached counts each
            viewer once. New followers includes companies and individuals across
            Colabb who still follow you.
          </p>
        </section>
      )}
      <section className="referrals-card referrals-activity">
        <div className="referrals-activity-heading">
          <h2>
            Your team’s invitations
            {data && (
              <span className="referrals-total">{data.items.length}</span>
            )}
          </h2>
          <div className="referrals-filters" aria-label="Filter invitations">
            {[
              ["all", "All"],
              ["pending", "In progress"],
              ["onboarded", "Onboarded"],
            ].map(([key, label]) => (
              <button
                key={key}
                aria-pressed={filter === key}
                onClick={() => setFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        {!data && !error ? (
          <p role="status">Loading invitations…</p>
        ) : !items.length ? (
          <div className="referrals-empty">
            <Mail size={24} />
            <p>
              {data?.items.length
                ? "No invitations in this group yet."
                : "Your first invitation starts here."}
            </p>
            <span>
              {data?.items.length
                ? "Try another filter."
                : "Invite a supplier, installer or company you’ve worked with."}
            </span>
          </div>
        ) : (
          <div className="referrals-list">
            {items.map((i) => (
              <article key={i.id} className="referrals-row">
                <span
                  className={`referrals-row-icon ${i.status === "onboarded" ? "complete" : ""}`}
                >
                  {i.status === "onboarded" ? (
                    <Check size={18} />
                  ) : (
                    <Mail size={18} />
                  )}
                </span>
                <div className="referrals-contact">
                  <strong>
                    {i.joined_company_slug ? (
                      <Link to={"/" + i.joined_company_slug}>
                        {i.joined_company_name}
                      </Link>
                    ) : (
                      i.first_name
                    )}
                  </strong>
                  <span>{i.email}</span>
                  {!i.joined_company_name && i.suggested_company_name && (
                    <span>{i.suggested_company_name}</span>
                  )}
                  <small>
                    {i.source === "link" ? "Shared link from" : "Invited by"}{" "}
                    {i.invited_by_name || "your team"} · {date(i.created_at)}
                  </small>
                </div>
                <div className="referrals-row-status">
                  <span className={"referrals-status " + i.status}>
                    {i.status === "joined" && <Clock3 size={13} />}{" "}
                    {statusLabels[i.status]}
                  </span>
                  {i.status === "invited" && (
                    <small>
                      {i.delivery === "failed"
                        ? "Email couldn’t be delivered"
                        : i.delivery === "queued"
                          ? "Email queued"
                          : "Email sent"}
                    </small>
                  )}
                </div>
                <div className="referrals-row-actions">
                  {i.source === "email" &&
                    !i.accepted_at &&
                    ["invited", "expired", "withdrawn"].includes(i.status) && (
                      <button
                        className="referrals-text-button"
                        disabled={
                          task.busy ||
                          i.send_count >= 3 ||
                          Date.now() - new Date(i.last_sent_at).getTime() <
                            86400000
                        }
                        title="Resend after 24 hours; up to three emails per contact"
                        onClick={() =>
                          void task.run(async () => {
                            await post(`/referrals/${i.id}/resend`);
                            setVersion((v) => v + 1);
                          })
                        }
                      >
                        Resend
                      </button>
                    )}
                  {!i.accepted_at &&
                    ["invited", "expired"].includes(i.status) && (
                      <button
                        aria-label={"Withdraw invitation to " + i.first_name}
                        className="referrals-dismiss"
                        disabled={task.busy}
                        onClick={() =>
                          void task.run(async () => {
                            await post(`/referrals/${i.id}/withdraw`);
                            setVersion((v) => v + 1);
                          })
                        }
                      >
                        <X size={16} />
                      </button>
                    )}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
      <details className="referrals-rules">
        <summary>What counts as a completed referral?</summary>
        <p>
          A separate business must accept your email invitation or join through
          your shared link, create or claim its company profile, verify its work
          email, and add its overview, website, company type, services, location
          and service area. A verified work email must match its website, or the
          company must have an approved profile claim.
        </p>
        <p>
          Each business counts once, for the first referral it accepts. Existing
          Colabb companies, duplicates and companies sharing team members with
          yours do not count. Invitations last 30 days; accepted referrals have
          90 days to complete onboarding.
        </p>
        <p>
          Badges recognize completed referrals, not trade licenses or
          certifications. Recommendation boosts respect service relevance,
          location, blocks and user preferences. They don’t guarantee views,
          inquiries or jobs.
        </p>
      </details>
    </section>
  );
}

type SharedInvitation = {
  code: string;
  company_id: string;
  company_name: string;
  username: string;
  inviter_name: string;
};
export function ColabbReferralLinkPage() {
  const { username, code } = useParams();
  const navigate = useNavigate();
  const [invite, setInvite] = useState<SharedInvitation | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    setInvite(null);
    setError("");
    api<SharedInvitation>("/referral-links/" + code)
      .then((v) => {
        if (!active) return;
        setInvite(v);
        if (v.username !== username)
          navigate("/join-colabb/" + v.username + "/" + code, {
            replace: true,
          });
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [code, username, navigate]);
  if (error) return <UnavailableInvitation error={error} />;
  if (!invite)
    return (
      <section className="referral-signup referrals-card">
        <p role="status">Loading your invitation…</p>
      </section>
    );
  return (
    <ReferralSignup
      invitation={invite}
      source={{ kind: "link", key: code! }}
      path={"/join-colabb/" + username + "/" + code}
    />
  );
}

type Invite = {
  company_id: string;
  first_name: string;
  name: string;
  inviter_name: string;
  email: string;
  account_exists: boolean;
  accepted: boolean;
  suggested_company?: Company | null;
};
function UnavailableInvitation({ error }: { error: string }) {
  return (
    <section className="referral-signup referrals-card">
      <h1>This invitation isn’t available.</h1>
      <FormError error={error} />
      <Link className="button primary" to="/signup">
        Join Colabb <ArrowRight size={17} />
      </Link>
    </section>
  );
}
export function ColabbInvitationPage() {
  const { token } = useParams();
  const [invite, setInvite] = useState<Invite | null>(null);
  const [error, setError] = useState("");
  const [declined, setDeclined] = useState(false);
  useEffect(() => {
    let current = true;
    setInvite(null);
    setError("");
    api<Invite>("/referrals/preview/" + token)
      .then((v) => {
        if (current) setInvite(v);
      })
      .catch((e) => {
        if (current) setError(e.message);
      });
    return () => {
      current = false;
    };
  }, [token]);
  if (declined)
    return (
      <section className="referral-signup referrals-card">
        <Check size={30} />
        <h1>Invitation declined.</h1>
        <p>
          We won’t send further Colabb referral invitations to this address.
        </p>
        <Link to="/network">Explore Colabb</Link>
      </section>
    );
  if (error) return <UnavailableInvitation error={error} />;
  if (!invite)
    return (
      <section className="referral-signup referrals-card">
        <p role="status">Loading your invitation…</p>
      </section>
    );
  return (
    <ReferralSignup
      invitation={{ ...invite, company_name: invite.name }}
      source={{ kind: "email", key: token! }}
      path={"/welcome/" + token}
      onDecline={async () => {
        await post("/referrals/invitation/" + token + "/decline");
        setDeclined(true);
      }}
    />
  );
}
