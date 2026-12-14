import { AccountUpdates, NotificationPreferences } from "./notifications";
import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCheck,
  Mail,
  ShieldCheck,
  Monitor,
  Smartphone,
  Users,
  MessageCircle,
  Building2,
  Sun,
  Zap,
  BriefcaseBusiness,
  LockKeyhole,
  MapPin,
  Search,
} from "lucide-react";
import { api, post } from "./api";
import { companyTypes } from "../../api/src/shared/company-types";
import { useApp } from "./context";
import { Logo } from "./identity";
import type { Company, Session } from "./types";
import { UsernameField } from "./management";
import { CompanyAccessPicker } from "./team-access";
import { CompanyMatches } from "./company-matches";
import {
  SunhubAuthLink,
  SunhubPopupStatus,
  useSunhubPopup,
  sunhubAuthError,
  sunhubReturnTo,
  useSunhubAuth,
} from "./sunhub-auth";
import { AccountLayout, ErrorMessage, Password, useAction } from "./access";

const services = [
  "Installation",
  "Design",
  "Engineering",
  "O&M",
  "Energy storage",
  "Equipment supply",
];

function OnboardingContext({
  company,
  email,
  needsVerification,
  current,
  individual,
  verificationOnly,
}: {
  company: Company | undefined;
  email: string;
  needsVerification: boolean;
  current: "company" | "ready";
  individual: boolean;
  verificationOnly: boolean;
}) {
  const stages = verificationOnly
    ? ["Confirm your email"]
    : ["Confirm your email", "Find your team", "Your work"];
  const stage = needsVerification
    ? 0
    : current === "company"
      ? 1
      : stages.length - 1;
  return (
    <aside className="access-onboarding-context">
      {company && (
        <div className="access-company-summary">
          <Logo company={company} size="tiny" />
          <div>
            <small>Your company</small>
            <strong>{company.name}</strong>
          </div>
        </div>
      )}
      <h2>{verificationOnly ? "Your account" : "Account setup"}</h2>
      <ol className="access-steps" aria-label="Account setup progress">
        {stages.map((label, index) => (
          <li
            key={label}
            className={
              index === stage ? "is-current" : index < stage ? "is-done" : ""
            }
            aria-current={index === stage ? "step" : undefined}
          >
            <span className="access-step-number">
              {index < stage ? <Check size={16} /> : index + 1}
            </span>
            <span>{label}</span>
            {index === stage && <small>Current step</small>}
          </li>
        ))}
      </ol>
      <div className="access-signed-in">
        <span>Signed in as</span>
        <strong>{email}</strong>
      </div>
      <p className="access-side-note">
        {individual
          ? "Your own account to explore companies and solar work."
          : "One company profile. Separate sign-ins for everyone on the team."}
      </p>
    </aside>
  );
}

export function Onboarding({
  onDone,
  verificationOnly = false,
  teamSetup = false,
}: {
  onDone: () => void;
  verificationOnly?: boolean;
  teamSetup?: boolean;
}) {
  const { session, company: activeCompany, setSession, refresh } = useApp();
  const task = useAction();
  const navigate = useNavigate();
  const company = teamSetup ? undefined : activeCompany;
  const individual = session.user?.account_type === "individual";
  const [username, setUsername] = useState(company?.username || "");
  const [companyName, setCompanyName] = useState(company?.name || "");
  const [addingCompany, setAddingCompany] = useState(!!company);
  const needsVerification =
    (verificationOnly || session.verificationRequired !== false) &&
    !session.user?.email_verified_at;
  const [step, setStep] = useState<"company" | "ready">(
      // Personal signup is already complete after email verification. People
      // who still need onboarding must keep the option to find their team.
      company?.role === "member" ? "ready" : "company",
    ),
    [challengeId, setChallengeId] = useState(session.challengeId || ""),
    [cooldown, setCooldown] = useState(0),
    [sent, setSent] = useState(!!session.challengeId);
  const [type, setType] = useState(
      companyTypes.some((choice) => choice.value === company?.type)
        ? company!.type
        : "",
    ),
    [selected, setSelected] = useState<string[]>(company?.services || []);
  useEffect(() => {
    if (!cooldown) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);
  const complete = async (destination?: string) => {
    setSession(await post("/onboarding/complete", { followIds: [] }));
    refresh();
    onDone();
    if (destination) navigate(destination);
  };
  return (
    <AccountLayout
      className={needsVerification ? "account-authentication" : "account-onboarding"}
      context={!needsVerification &&
        <OnboardingContext
          company={company || undefined}
          email={session.user?.email || ""}
          needsVerification={needsVerification}
          current={step}
          individual={individual}
          verificationOnly={verificationOnly}
        />
      }
    >
      {needsVerification ? (
        <>
          <div className="account-symbol">
            <Mail />
          </div>
          <div className="account-heading">
            <h1>Check your inbox.</h1>
            <p>
              {sent
                ? "We sent a six-digit code to"
                : "Verify the email for your account."}
              <br />
              <strong>{session.user?.email}</strong>
            </p>
          </div>
          <form
            className="account-form"
            onSubmit={(e) => {
              e.preventDefault();
              const code = new FormData(e.currentTarget).get("code");
              void task.run(async () => {
                const verified = await post("/auth/verification/confirm", {
                  challengeId,
                  code,
                });
                setSession(verified);
                if (verificationOnly) onDone();
              });
            }}
          >
            <label>
              Verification code
              <input
                name="code"
                className="code-input"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={6}
                placeholder="000000"
                autoFocus
                required
              />
            </label>
            <ErrorMessage message={task.error} />
            <button
              className="account-primary"
              disabled={task.busy || !challengeId}
            >
              {task.busy ? "Verifying…" : "Verify email"}
              <ArrowRight size={18} />
            </button>
          </form>
          <button
            className="account-link back-link"
            disabled={task.busy || cooldown > 0}
            onClick={() =>
              void task.run(async () => {
                const r = await post("/auth/verification/request");
                if (r.verified) setSession(await api("/session"));
                else setChallengeId(r.challengeId);
                setSent(true);
                setCooldown(60);
              })
            }
          >
            {cooldown
              ? `Resend in ${cooldown}s`
              : sent
                ? "Resend code"
                : "Send verification code"}
          </button>
          <p className="account-note">
            Codes expire after 10 minutes. Check your spam folder too.
          </p>
        </>
      ) : step === "company" && !addingCompany ? (
        <>
          <CompanyAccessPicker
            onCreate={(name) => {
              setCompanyName(name);
              setAddingCompany(true);
            }}
            onLeave={onDone}
          />
          <ErrorMessage message={task.error} />
        </>
      ) : step === "company" ? (
        <>
          <div className="account-heading">
            <span className="account-eyebrow">YOUR COMPANY</span>
            <h1>
              {company ? "Make your capabilities clear." : "Add your company."}
            </h1>
            <p>
              Help the right people find you. You can refine your profile
              anytime.
            </p>
          </div>
          <form
            className="account-form"
            onSubmit={(e) => {
              e.preventDefault();
              const d = Object.fromEntries(new FormData(e.currentTarget));
              void task.run(async () => {
                setSession(
                  await post("/onboarding/company", {
                    ...d,
                    createNew: teamSetup,
                    username: username || undefined,
                    type,
                    services: selected,
                    serviceAreas: company?.service_areas || [],
                    tagline: company?.tagline || "",
                  }),
                );
                setStep("ready");
              });
            }}
          >
            <label>
              Company name
              <input
                name="name"
                autoComplete="organization"
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                minLength={2}
                maxLength={120}
                required
                placeholder="Your company’s name"
              />
            </label>
            <CompanyMatches
              name={companyName}
              exceptId={company?.id}
              onSelect={onDone}
            />
            <UsernameField
              value={username}
              onChange={setUsername}
              current={company?.username}
            />
            <label>
              Business type
              <select
                name="type"
                aria-label="Business type"
                aria-describedby="onboarding-type-help"
                value={type}
                onChange={(e) => setType(e.target.value)}
                required
              >
                <option value="" disabled>
                  Choose business type
                </option>
                {companyTypes.map(({ value, label }) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
              <small id="onboarding-type-help">
                {companyTypes.find((choice) => choice.value === type)
                  ?.description ||
                  "Choose the option that best describes your main business."}
              </small>
            </label>
            <label>
              Based in
              <input
                name="location"
                autoComplete="address-level2"
                defaultValue={company?.location}
                placeholder="City, state or country"
                minLength={2}
                maxLength={160}
                required
              />
            </label>
            <fieldset>
              <legend>
                Your services <small>optional</small>
              </legend>
              <div className="service-choices">
                {services.map((s) => (
                  <button
                    type="button"
                    key={s}
                    aria-pressed={selected.includes(s)}
                    onClick={() =>
                      setSelected(
                        selected.includes(s)
                          ? selected.filter((v) => v !== s)
                          : [...selected, s],
                      )
                    }
                  >
                    {selected.includes(s) && <Check size={12} />}
                    {s}
                  </button>
                ))}
              </div>
            </fieldset>
            <ErrorMessage message={task.error} />
            {!company && (
              <label className="access-authority">
                <input type="checkbox" required />
                <span>
                  I’m authorized to create and manage this company’s profile.
                </span>
              </label>
            )}
            <p className="account-note">
              Your company gets a public directory profile. Add the services and
              areas you cover so people can find you.
            </p>
            <button className="account-primary" disabled={task.busy}>
              {task.busy
                ? "Saving…"
                : company
                  ? "Save and continue"
                  : "Create company"}
              <ArrowRight size={18} />
            </button>
          </form>
          {!company && (
            <button
              type="button"
              className="account-link back-link"
              disabled={task.busy}
              onClick={() => {
                setAddingCompany(false);
                task.setError("");
              }}
            >
              <ArrowLeft size={15} />
              Search existing companies
            </button>
          )}
          {company && (
            <button
              className="account-link back-link"
              disabled={task.busy}
              onClick={() => void task.run(() => complete())}
            >
              Finish setup later
            </button>
          )}
        </>
      ) : (
        <>
          <div className="account-symbol">
            <CheckCheck />
          </div>
          <div className="account-heading">
            <span className="account-eyebrow">YOU’RE READY</span>
            <h1>
              {individual
                ? "Explore the work ahead."
                : "What’s next for your company?"}
            </h1>
            <p>
              {individual
                ? "Discover solar businesses and see the projects looking for a team."
                : "Find projects that fit your team, or find a company to get your next job done. You can do both with this account."}
            </p>
          </div>
          <ErrorMessage message={task.error} />
          <button
            className="account-primary"
            disabled={task.busy}
            onClick={() => void task.run(() => complete("/jobs"))}
          >
            {task.busy ? "Finishing up…" : "Find work"}
            <ArrowRight size={18} />
          </button>
          <button
            className="account-link back-link"
            disabled={task.busy}
            onClick={() =>
              void task.run(() =>
                complete(individual ? "/providers" : "/jobs/new"),
              )
            }
          >
            {individual ? "Explore companies" : "I need to hire a company"}
          </button>
        </>
      )}
      <div className="account-footnote">
        <Zap size={15} />
        The working network for solar.
      </div>
    </AccountLayout>
  );
}

type Device = {
  id: string;
  user_agent: string;
  current: boolean;
  last_seen_at: string;
};
export function AccountSecurity() {
  const { session, setSession, refresh, toast } = useApp(),
    task = useAction();
  const [devices, setDevices] = useState<Device[]>([]),
    [revision, setRevision] = useState(0);
  const location = useLocation(),
    navigate = useNavigate();
  const sunhubEnabled = useSunhubAuth();
  useEffect(() => {
    const id = location.hash.slice(1);
    if (id === "notifications" || id === "updates")
      requestAnimationFrame(() =>
        document.getElementById(id)?.scrollIntoView({ block: "start" }),
      );
  }, [location.hash]);
  const [sunhubError, setSunhubError] = useState(() => {
    const code = new URLSearchParams(location.search).get("sso_error");
    return code ? sunhubAuthError(code) : "";
  });
  const [sunhubLinked, setSunhubLinked] = useState(
    () =>
      new URLSearchParams(location.search).get("sunhub_linked") === "1" &&
      session.user?.sunhubLinked,
  );
  const sunhubPopup = useSunhubPopup({
    expectedUserId: session.user?.id,
    onSuccess: (value) => {
      setSession(value);
      refresh();
      setSunhubLinked(true);
      setSunhubError("");
      setRevision((v) => v + 1);
    },
  });
  useEffect(() => {
    if (sunhubPopup.pending) setSunhubError("");
  }, [sunhubPopup.pending]);
  useEffect(() => {
    const query = new URLSearchParams(location.search);
    if (query.has("sso_error") || query.has("sunhub_linked"))
      navigate(
        sunhubReturnTo(location.pathname + location.search + location.hash),
        { replace: true },
      );
  }, [location.pathname, location.search, location.hash, navigate]);
  useEffect(() => {
    api<{ sessions: Device[] }>("/auth/sessions")
      .then((r) => setDevices(r.sessions))
      .catch((e) => task.setError(e.message));
  }, [revision]);
  if (!session.user)
    return <div className="security-page">Sign in to manage your account.</div>;
  return (
    <div className="security-page">
      <div className="account-heading">
        <span className="account-eyebrow">YOUR ACCOUNT</span>
        <h1>Safe. Signed in. In control.</h1>
        <p>Manage your password and where you’re signed in.</p>
      </div>
      <ErrorMessage message={sunhubError} />
      {sunhubLinked && (
        <div className="account-success" role="status">
          <Check size={18} />
          Sunhub is linked. You can now sign in with either account.
        </div>
      )}
      <div className="security-grid">
        <section>
          <h2>
            <ShieldCheck size={20} />
            Account details
          </h2>
          <strong>{session.user.name}</strong>
          <p>{session.user.email}</p>
          <Link className="account-link" to="/account/profile">Edit your profile and privacy</Link>
          <span className="verified-label">
            {session.user.email_verified_at ? (
              <>
                <Check size={14} />
                Email verified
              </>
            ) : (
              "Email verification pending"
            )}
          </span>
          {(sunhubEnabled || session.user.sunhubLinked) && (
            <div className="sunhub-account-linking">
              <h3>Sunhub account</h3>
              {session.user.sunhubLinked ? (
                <div className="sunhub-account-linked">
                  <CheckCheck size={19} />
                  Linked to Sunhub
                </div>
              ) : (
                <>
                  <p>
                    Link the Sunhub account that uses {session.user.email}. Your
                    Colabb profile and conversations stay with you.
                  </p>
                  <SunhubAuthLink
                    intent="link"
                    accountType={session.user.account_type || "company"}
                    returnTo="/account"
                    disabled={task.busy || sunhubPopup.pending}
                    popup={sunhubPopup}
                  />
                </>
              )}
              <SunhubPopupStatus popup={sunhubPopup} />
            </div>
          )}
          {session.user.hasPassword === false ? (
            <div className="sunhub-password-note">
              <h3>Password</h3>
              <p>
                You sign in with Sunhub. To add a separate Colabb password, use
                Forgot password on the Colabb sign-in screen.
              </p>
            </div>
          ) : (
            <>
              <h3>Change password</h3>
              <form
                className="account-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (sunhubPopup.pending) return;
                  const form = e.currentTarget,
                    d = Object.fromEntries(new FormData(form));
                  void task.run(async () => {
                    await post("/auth/password/change", d);
                    form.reset();
                    setRevision((v) => v + 1);
                    toast(
                      "Password changed. Other devices have been signed out.",
                    );
                  });
                }}
              >
                <Password name="currentPassword" label="Current password" />
                <Password creating label="New password" />
                <ErrorMessage message={task.error} />
                <button
                  className="account-primary"
                  disabled={task.busy || sunhubPopup.pending}
                >
                  Update password
                </button>
              </form>
            </>
          )}
        </section>
        <section>
          <h2>
            <Monitor size={20} />
            Your devices
          </h2>
          <p>Only keep sessions you recognize.</p>
          <div className="device-list">
            {devices.map((d) => (
              <div key={d.id}>
                {/Android|iPhone/i.test(d.user_agent) ? (
                  <Smartphone size={22} />
                ) : (
                  <Monitor size={22} />
                )}
                <span>
                  <strong>
                    {/Android|sunhub|connect|reqwest/i.test(d.user_agent)
                      ? "Connect for Android"
                      : /Firefox/i.test(d.user_agent)
                        ? "Firefox"
                        : /Chrome/i.test(d.user_agent)
                          ? "Chrome"
                          : /Safari/i.test(d.user_agent)
                            ? "Safari"
                            : "Connect session"}
                  </strong>
                  <small>
                    {d.current
                      ? "This device"
                      : "Active " + new Date(d.last_seen_at).toLocaleString()}
                  </small>
                </span>
                {d.current ? (
                  <span className="current-device">Current</span>
                ) : (
                  <button
                    className="account-link"
                    disabled={task.busy}
                    onClick={() =>
                      void task.run(async () => {
                        await post("/auth/sessions/revoke", { id: d.id });
                        setRevision((v) => v + 1);
                      })
                    }
                  >
                    Sign out
                  </button>
                )}
              </div>
            ))}
          </div>
          <button
            className="button"
            disabled={task.busy || devices.length < 2}
            onClick={() =>
              void task.run(async () => {
                await post("/auth/sessions/revoke", { others: true });
                setRevision((v) => v + 1);
                toast("Other devices signed out.");
              })
            }
          >
            Sign out other devices
          </button>
        </section>
        <NotificationPreferences />
        <AccountUpdates />
      </div>
    </div>
  );
}
