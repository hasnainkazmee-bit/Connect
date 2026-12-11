import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  Building2,
  Check,
  Eye,
  EyeOff,
  Search,
} from "lucide-react";
import { api, post } from "./api";
import { useApp } from "./context";
import { Logo } from "./identity";
import { FormError, useAction } from "./management";
import type { Company, Session } from "./types";
import "./brand/referral-signup.css";

type Choice =
  | { kind: "create"; name: string }
  | { kind: "claim" | "join"; companyId: string; company: Company };
type Setup = {
  referring_company_id: string;
  company: Company;
  kind: "create" | "claim" | "join";
  status:
    | "verify_email"
    | "ready"
    | "claim_ready"
    | "claim_pending"
    | "review_required"
    | "join_required"
    | "join_pending";
  role: string | null;
};
type SignupResult = Session & { referralSetup: Setup | null };
export type ReferralInvitation = {
  company_id: string;
  company_name: string;
  inviter_name: string;
  first_name?: string;
  email?: string;
  account_exists?: boolean;
  accepted?: boolean;
  suggested_company?: Company | null;
};

export function ReferralSignup({
  invitation,
  source,
  path,
  onDecline,
}: {
  invitation: ReferralInvitation;
  source: { kind: "email" | "link"; key: string };
  path: string;
  onDecline?: () => Promise<void>;
}) {
  const { session, setSession, refresh, signIn } = useApp();
  const navigate = useNavigate();
  const task = useAction();
  const storageKey = "colabb-referral-choice:" + source.key;
  const [choice, setChoice] = useState<Choice | null>(null);
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<Company[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [step, setStep] = useState<"company" | "account" | "setup">("company");
  const [setup, setSetup] = useState<Setup | null>(null);
  const [eligibility, setEligibility] = useState<
    "loading" | "new" | "resume" | "existing"
  >(session.user ? "loading" : "new");
  const [visible, setVisible] = useState(false);
  const [challengeId, setChallengeId] = useState(session.challengeId || "");
  const [cooldown, setCooldown] = useState(0);
  const mountedUser = useRef<string | null>(null);
  function chosen(value: Choice) {
    setChoice(value);
    setStep("account");
    task.setError("");
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(value));
    } catch {
      /* Storage is optional. */
    }
  }
  function apply(result: SignupResult) {
    setSession(result);
    refresh();
    setSetup(result.referralSetup);
    setEligibility("resume");
    if (result.challengeId) setChallengeId(result.challengeId);
    if (result.referralSetup?.status === "ready") {
      try {
        sessionStorage.removeItem(storageKey);
      } catch {
        /* Storage is optional. */
      }
      navigate(
        ["owner", "admin"].includes(result.referralSetup.role || "")
          ? "/settings/profile/overview"
          : "/network",
        { replace: true },
      );
    } else setStep("setup");
  }
  const advance = async () =>
    apply(await post<SignupResult>("/referrals/company-setup"));
  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(storageKey) || "null");
      if (saved && ["create", "claim", "join"].includes(saved.kind)) {
        setChoice(saved);
        setStep("account");
      }
    } catch {
      /* A fresh search remains available. */
    }
  }, [storageKey]);
  useEffect(() => {
    let active = true;
    if (!session.user) {
      setEligibility("new");
      mountedUser.current = null;
      return;
    }
    if (mountedUser.current === session.user.id) return;
    mountedUser.current = session.user.id;
    setEligibility("loading");
    api<{ setup: Setup | null; referringCompanyId: string | null }>(
      "/referrals/company-setup",
    )
      .then(async (data) => {
        if (!active) return;
        if (data.referringCompanyId !== invitation.company_id) {
          setEligibility("existing");
          return;
        }
        setEligibility("resume");
        if (data.setup) {
          const result = await post<SignupResult>("/referrals/company-setup");
          if (active) apply(result);
        }
      })
      .catch((error) => {
        if (active) {
          task.setError(error.message);
          setEligibility("resume");
        }
      });
    return () => {
      active = false;
      mountedUser.current = null;
    };
  }, [session.user?.id, invitation.company_id, source.key]);
  useEffect(() => {
    if (!cooldown) return;
    const timer = setTimeout(() => setCooldown((v) => v - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);
  useEffect(() => {
    setMatches([]);
    setSearchError("");
    if (query.trim().length < 2) {
      setSearching(false);
      return;
    }
    const controller = new AbortController();
    setSearching(true);
    const timer = setTimeout(() => {
      api<{ companies: Company[] }>(
        "/directory/matches?q=" + encodeURIComponent(query.trim()),
        { signal: controller.signal },
      )
        .then((data) => {
          if (!controller.signal.aborted)
            setMatches(
              data.companies.filter((c) => c.id !== invitation.company_id),
            );
        })
        .catch((error) => {
          if (!controller.signal.aborted) setSearchError(error.message);
        })
        .finally(() => {
          if (!controller.signal.aborted) setSearching(false);
        });
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, invitation.company_id]);
  const selectedCompany =
    setup?.company ||
    (choice && choice.kind !== "create" ? choice.company : null);
  const companyName =
    selectedCompany?.name || (choice?.kind === "create" ? choice.name : "");
  const existing =
    eligibility === "existing" || (!session.user && invitation.account_exists);
  const mismatch =
    session.user &&
    invitation.email &&
    session.user.email.toLowerCase() !== invitation.email.toLowerCase();
  const requestCode = async () => {
    const result = await post("/auth/verification/request");
    if (result.verified) await advance();
    else {
      setChallengeId(result.challengeId);
      setCooldown(60);
    }
  };
  return (
    <section className="referral-signup referrals-card">
      <p className="referral-sender">
        <strong>{invitation.inviter_name}</strong> from{" "}
        <strong>{invitation.company_name}</strong> invited you to Colabb.
      </p>
      {eligibility === "loading" ? (
        <p role="status">Opening your invitation…</p>
      ) : mismatch ? (
        <>
          <h1>Use your invited email.</h1>
          <p>
            This invitation is for <strong>{invitation.email}</strong>. You’re
            signed in as {session.user!.email}.
          </p>
          <button
            className="button primary"
            disabled={task.busy}
            onClick={() =>
              void task.run(async () => {
                await post("/auth/logout");
                setSession({
                  user: null,
                  companies: [],
                  activeCompanyId: null,
                });
                signIn(path);
              })
            }
          >
            Switch account
          </button>
        </>
      ) : existing ? (
        <>
          <h1>You’re already on Colabb.</h1>
          <p>
            Referrals are for new members. Continue with your existing account.
          </p>
          {session.user ? (
            <Link className="button primary" to="/network">
              Open Colabb <ArrowRight size={17} />
            </Link>
          ) : (
            <button className="button primary" onClick={() => signIn(path)}>
              Sign in <ArrowRight size={17} />
            </button>
          )}
        </>
      ) : (
        <>
          <ol
            className="referral-signup-steps"
            aria-label="Join Colabb progress"
          >
            {["Company", "Account", "Profile"].map((label, i) => (
              <li
                key={label}
                className={
                  i === (step === "company" ? 0 : step === "account" ? 1 : 2)
                    ? "active"
                    : ""
                }
                aria-current={
                  i === (step === "company" ? 0 : step === "account" ? 1 : 2)
                    ? "step"
                    : undefined
                }
              >
                <span>{i + 1}</span>
                {label}
              </li>
            ))}
          </ol>
          {step === "company" ? (
            <>
              <h1>What’s your company called?</h1>
              <p>Find your profile to claim it, or create a new one.</p>
              {invitation.suggested_company && !query && (
                <div className="referral-suggested-company">
                  <p>Your contact suggested this company. Is it yours?</p>
                  <button
                    type="button"
                    className="referral-company-result"
                    onClick={() => {
                      const c = invitation.suggested_company!;
                      chosen({
                        kind:
                          c.listing_status === "unclaimed" ? "claim" : "join",
                        companyId: c.id,
                        company: c,
                      });
                    }}
                  >
                    <Logo company={invitation.suggested_company} size="tiny" />
                    <span>
                      <strong>{invitation.suggested_company.name}</strong>
                      <small>
                        {invitation.suggested_company.location ||
                          "Company profile"}
                      </small>
                    </span>
                    <b>
                      Select
                      <ArrowRight size={15} />
                    </b>
                  </button>
                  <small>Or search for a different company below.</small>
                </div>
              )}
              <label className="referral-company-search">
                <Search size={20} />
                <span className="sr-only">Company name</span>
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search your company name"
                  autoComplete="organization"
                  maxLength={120}
                />
              </label>
              <div className="referral-company-results" aria-live="polite">
                {searching ? (
                  <p role="status">Searching companies…</p>
                ) : searchError ? (
                  <FormError error={searchError} />
                ) : (
                  <>
                    {matches.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        className="referral-company-result"
                        onClick={() =>
                          chosen({
                            kind:
                              c.listing_status === "unclaimed"
                                ? "claim"
                                : "join",
                            companyId: c.id,
                            company: c,
                          })
                        }
                      >
                        <Logo company={c} size="tiny" />
                        <span>
                          <strong>{c.name}</strong>
                          <small>
                            {c.location ||
                              (c.listing_status === "unclaimed"
                                ? "Company profile"
                                : "Already on Colabb")}
                          </small>
                        </span>
                        <b>
                          {c.listing_status === "unclaimed"
                            ? "Claim"
                            : "Request to join"}
                          <ArrowRight size={15} />
                        </b>
                      </button>
                    ))}
                    {query.trim().length >= 2 &&
                      !matches.some(
                        (c) =>
                          c.name.toLowerCase() === query.trim().toLowerCase(),
                      ) && (
                        <div className="referral-company-create">
                          <p>
                            {matches.length
                              ? "Don’t see your company?"
                              : "No matching company found."}
                          </p>
                          <button
                            className="button primary"
                            onClick={() =>
                              chosen({ kind: "create", name: query.trim() })
                            }
                          >
                            <Building2 size={17} />
                            Create “{query.trim()}”<ArrowRight size={17} />
                          </button>
                        </div>
                      )}
                  </>
                )}
              </div>
              {!session.user && (
                <button
                  type="button"
                  className="referrals-text-button"
                  onClick={() => signIn(path)}
                >
                  Already have an account? Sign in
                </button>
              )}
            </>
          ) : (
            <>
              <div className="referral-selected-company">
                {selectedCompany ? (
                  <Logo company={selectedCompany} size="tiny" />
                ) : (
                  <Building2 size={22} />
                )}
                <span>
                  <small>
                    {(setup?.kind || choice?.kind) === "create"
                      ? "New company profile"
                      : (setup?.kind || choice?.kind) === "join"
                        ? "Request team access"
                        : "Claim company profile"}
                  </small>
                  <strong>{companyName}</strong>
                </span>
                {step === "account" && (
                  <button
                    type="button"
                    className="referrals-text-button"
                    onClick={() => {
                      setStep("company");
                      setQuery(companyName);
                      task.setError("");
                    }}
                  >
                    Change
                  </button>
                )}
              </div>
              {step === "account" ? (
                <>
                  <h1>
                    {session.user
                      ? "Continue your company setup."
                      : "Create your account."}
                  </h1>
                  <p>
                    {choice?.kind === "join"
                      ? "The company’s admin will approve your access."
                      : source.kind === "email"
                        ? "You’ll be signed in automatically to continue setting up your company."
                        : "Confirm your work email to continue setting up your company."}
                  </p>
                  {session.user ? (
                    <button
                      className="button primary"
                      disabled={task.busy}
                      onClick={() =>
                        void task.run(async () =>
                          apply(
                            await post("/referrals/company-setup", {
                              company: choice,
                            }),
                          ),
                        )
                      }
                    >
                      Continue as {session.user.name}
                      <ArrowRight size={17} />
                    </button>
                  ) : (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const form = new FormData(e.currentTarget);
                        void task.run(async () =>
                          apply(
                            await post<SignupResult>(
                              source.kind === "email"
                                ? `/referrals/invitation/${source.key}/register`
                                : "/auth/register",
                              {
                                name: form.get("name"),
                                password: form.get("password"),
                                referralCompany: choice,
                                ...(source.kind === "link"
                                  ? {
                                      email: form.get("email"),
                                      accountType: "company",
                                      referralLinkCode: source.key,
                                    }
                                  : {}),
                              },
                            ),
                          ),
                        );
                      }}
                    >
                      <label>
                        Your name
                        <input
                          name="name"
                          defaultValue={invitation.first_name || ""}
                          autoComplete="name"
                          minLength={2}
                          maxLength={100}
                          required
                        />
                      </label>
                      <label>
                        Work email
                        <input
                          name="email"
                          type="email"
                          defaultValue={invitation.email || ""}
                          readOnly={!!invitation.email}
                          autoComplete="email"
                          maxLength={254}
                          required
                        />
                      </label>
                      <label>
                        Create password
                        <span className="referrals-password">
                          <input
                            name="password"
                            type={visible ? "text" : "password"}
                            autoComplete="new-password"
                            minLength={12}
                            maxLength={128}
                            required
                          />
                          <button
                            type="button"
                            aria-label={
                              visible ? "Hide password" : "Show password"
                            }
                            onClick={() => setVisible((v) => !v)}
                          >
                            {visible ? <EyeOff size={18} /> : <Eye size={18} />}
                          </button>
                        </span>
                        <small>At least 12 characters.</small>
                      </label>
                      <button className="button primary" disabled={task.busy}>
                        {task.busy
                          ? "Creating your account…"
                          : "Create account & continue"}
                        <ArrowRight size={17} />
                      </button>
                      <small>
                        By continuing, you agree to our{" "}
                        <Link to="/terms">Terms</Link> and{" "}
                        <Link to="/privacy">Privacy Policy</Link>.
                      </small>
                      <button
                        type="button"
                        className="referrals-text-button"
                        onClick={() => signIn(path)}
                      >
                        Already have an account? Sign in
                      </button>
                    </form>
                  )}
                </>
              ) : setup?.status === "verify_email" ? (
                <>
                  <h1>Confirm your email.</h1>
                  <p>
                    {challengeId
                      ? "Enter the six-digit code sent to "
                      : "Confirm your email to continue setting up your company: "}
                    <strong>{session.user?.email}</strong>.
                  </p>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const code = new FormData(e.currentTarget).get("code");
                      void task.run(async () => {
                        const verified = await post<Session>(
                          "/auth/verification/confirm",
                          { challengeId, code },
                        );
                        setSession(verified);
                        await advance();
                      });
                    }}
                  >
                    <label>
                      Verification code
                      <input
                        name="code"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        pattern="[0-9]{6}"
                        maxLength={6}
                        placeholder="000000"
                        required
                      />
                    </label>
                    <button
                      className="button primary"
                      disabled={task.busy || !challengeId}
                    >
                      Verify & open profile
                      <ArrowRight size={17} />
                    </button>
                  </form>
                  <button
                    type="button"
                    className="referrals-text-button"
                    disabled={task.busy || cooldown > 0}
                    onClick={() => void task.run(requestCode)}
                  >
                    {cooldown
                      ? `Resend in ${cooldown}s`
                      : challengeId
                        ? "Resend code"
                        : "Send verification code"}
                  </button>
                </>
              ) : setup?.status === "review_required" ? (
                <>
                  <h1>Confirm your company role.</h1>
                  <p>
                    Your email doesn’t match this company’s verified domain.
                    Send a short note so we can confirm your access.
                  </p>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const form = new FormData(e.currentTarget);
                      void task.run(async () => {
                        await post(`/companies/${setup.company.id}/claim`, {
                          method: "manual",
                          role: form.get("role"),
                          evidence: form.get("evidence"),
                        });
                        await advance();
                      });
                    }}
                  >
                    <label>
                      Your role
                      <input
                        name="role"
                        placeholder="Owner, manager…"
                        minLength={2}
                        maxLength={120}
                        required
                      />
                    </label>
                    <label>
                      How can we confirm your role?
                      <textarea
                        name="evidence"
                        placeholder="A company contact or a link showing your role"
                        minLength={30}
                        maxLength={2000}
                        required
                      />
                    </label>
                    <button className="button primary" disabled={task.busy}>
                      Request profile access
                      <ArrowRight size={17} />
                    </button>
                  </form>
                </>
              ) : setup?.status === "join_required" ? (
                <>
                  <h1>Request to join {companyName}.</h1>
                  <p>
                    This profile already has a manager. They’ll approve your
                    team access.
                  </p>
                  <button
                    className="button primary"
                    disabled={task.busy}
                    onClick={() =>
                      void task.run(async () => {
                        await post(
                          `/companies/${setup.company.id}/join-requests`,
                        );
                        await advance();
                      })
                    }
                  >
                    Request to join
                    <ArrowRight size={17} />
                  </button>
                </>
              ) : setup?.status === "claim_pending" ||
                setup?.status === "join_pending" ? (
                <>
                  <Check size={28} />
                  <h1>Your request is in.</h1>
                  <p>
                    {setup.status === "claim_pending"
                      ? "We’re reviewing your company access. Once approved, you can open the profile editor here."
                      : "Your company’s admin will review your request."}
                  </p>
                  <button
                    className="button primary"
                    disabled={task.busy}
                    onClick={() => void task.run(advance)}
                  >
                    Check access
                    <ArrowRight size={17} />
                  </button>
                  <Link
                    className="referrals-text-button"
                    to={"/" + (setup.company.username || setup.company.slug)}
                  >
                    View company profile
                  </Link>
                </>
              ) : (
                <>
                  <p role="status">Opening your company profile…</p>
                  <button
                    className="button"
                    disabled={task.busy}
                    onClick={() => void task.run(advance)}
                  >
                    Continue
                  </button>
                </>
              )}
            </>
          )}
        </>
      )}
      <FormError error={task.error} />
      {onDecline && !invitation.accepted && !session.user && (
        <button
          type="button"
          className="referrals-text-button referral-decline"
          disabled={task.busy}
          onClick={() => void task.run(onDecline)}
        >
          Decline invitation
        </button>
      )}
    </section>
  );
}
