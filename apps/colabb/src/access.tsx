import { useEffect, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, Check, Eye, EyeOff } from "lucide-react";
import { post } from "./api";
import type { Session } from "./types";
import { sunhubAuthError, sunhubReturnTo } from "./sunhub-auth";
import "./brand/access.css";

export function useAction() {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, setError, run };
}
export function ErrorMessage({ message }: { message: string }) {
  return message ? (
    <div className="account-error" role="alert">
      {message}
    </div>
  ) : null;
}
export function Password({
  label = "Password",
  name = "password",
  creating = false,
}: {
  label?: string;
  name?: string;
  creating?: boolean;
}) {
  const [show, setShow] = useState(false);
  return (
    <label>
      {label}
      <span className="password-field">
        <input
          aria-label={label}
          name={name}
          type={show ? "text" : "password"}
          required
          minLength={creating ? 12 : 1}
          maxLength={128}
          autoComplete={creating ? "new-password" : "current-password"}
        />
        <button
          type="button"
          aria-label={show ? "Hide password" : "Show password"}
          onClick={() => setShow(!show)}
        >
          {show ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      </span>
      {creating && (
        <small>Use at least 12 characters.</small>
      )}
    </label>
  );
}
export function AccountLayout({
  children,
  className = "",
  context,
}: {
  children: ReactNode;
  className?: string;
  context?: ReactNode;
}) {
  return (
    <div className={`account-experience colabb-access ${className}`}>
      {context && <div className="access-topline">
        <span>Your sign-in. Your company. Your work.</span>
      </div>}
      <div className="access-layout">
        {context}
        <section className="account-panel">{children}</section>
      </div>
    </div>
  );
}

export function AuthExperience({
  initialMode = "login",
  onSuccess,
  onModeChange,
  companyOnly = false,
  returnTo,
  sunhubErrorCode = "",
}: {
  initialMode?: "login" | "register";
  onSuccess: (session: Session) => void;
  onModeChange?: (mode: "login" | "register") => void;
  companyOnly?: boolean;
  returnTo?: string;
  sunhubErrorCode?: string;
}) {
  const [mode, setMode] = useState<"login" | "register" | "forgot" | "reset">(
      initialMode,
    ),
    [email, setEmail] = useState(""),
    [challengeId, setChallengeId] = useState(""),
    [notice, setNotice] = useState("");
  const [companySetup, setCompanySetup] = useState(() =>
    /^\/(jobs|providers|claim|invite|join|network\/rfps)(?:[/?#]|$)/.test(returnTo || ""),
  );
  const task = useAction();
  useEffect(() => {
    setMode(initialMode);
    task.setError("");
    setNotice("");
  }, [initialMode]);
  useEffect(() => {
    const id = location.hash.slice(1);
    if (id === "notifications" || id === "updates")
      requestAnimationFrame(() =>
        document.getElementById(id)?.scrollIntoView({ block: "start" }),
      );
  }, [location.hash]);
  const [sunhubError, setSunhubError] = useState(
    sunhubErrorCode ? sunhubAuthError(sunhubErrorCode) : "",
  );
  const destination = sunhubReturnTo(returnTo);
  const forCompany =
    companyOnly || /^\/(claim|invite|join)(?:\/|$)/.test(destination);
  const change = (value: typeof mode) => {
    setMode(value);
    if (value === "login" || value === "register") onModeChange?.(value);
    task.setError("");
    setNotice("");
    setSunhubError("");
  };
  return (
    <AccountLayout className="account-authentication">
      {(mode === "login" || mode === "register") && (
        <div className="access-modes" role="group" aria-label="Account access">
          {mode === "login" ? <span aria-current="page">Sign in</span> :
            <button type="button" disabled={task.busy} onClick={() => change("login")}>Sign in</button>}
          {mode === "register" ? <span aria-current="page">Join Colabb</span> :
            <button type="button" disabled={task.busy} onClick={() => change("register")}>Join Colabb</button>}
        </div>
      )}
      <div className="account-heading">
        <h1>
          {mode === "login"
            ? "Welcome back."
            : mode === "register"
              ? "Create your account."
              : mode === "forgot"
                ? "Forgot your password?"
                : "Choose a new password."}
        </h1>
        <p>
          {mode === "login"
            ? "Continue to your feed, messages and projects."
            : mode === "register"
              ? forCompany
                ? "Confirm your email, then continue with your selected company."
                : "Start with your personal profile. Add a company anytime."
              : mode === "forgot"
                ? "We’ll email you a six-digit code to reset it."
                : `If an account exists for ${email}, a code is on its way.`}
        </p>
      </div>
      {sunhubError && <ErrorMessage message={sunhubError} />}
      <form
        className="account-form"
        aria-busy={task.busy}
        key={mode}
        onSubmit={(e) => {
          e.preventDefault();
          if (task.busy) return;
          const data = Object.fromEntries(new FormData(e.currentTarget));
          void task.run(async () => {
            if (mode === "forgot") {
              const r = await post("/auth/password/request", { email });
              setChallengeId(r.challengeId);
              setMode("reset");
            } else if (mode === "reset") {
              await post("/auth/password/reset", { ...data, challengeId });
              setMode("login");
              setNotice("Password updated. Sign in with your new password.");
            } else
              onSuccess(
                await post<Session>("/auth/" + mode, {
                  ...data,
                  email,
                  ...(mode === "register" && {
                    accountType: forCompany || companySetup ? "company" : "individual",
                    personalSignup: !forCompany && !companySetup,
                  }),
                }),
              );
          });
        }}
      >
        {mode === "register" && (
          <label>
            Your name
            <input
              name="name"
              required
              minLength={2}
              maxLength={100}
              autoComplete="name"
              placeholder="Your full name"
            />
          </label>
        )}
        {mode !== "reset" && (
          <label>
            Email address
            <input
              name="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="you@company.com"
            />
          </label>
        )}
        {mode === "reset" && (
          <label>
            Email code
            <input
              className="code-input"
              name="code"
              inputMode="numeric"
              pattern="[0-9]{6}"
              maxLength={6}
              autoComplete="one-time-code"
              required
              placeholder="000000"
            />
          </label>
        )}
        {mode !== "forgot" && (
          <Password
            creating={mode !== "login"}
            label={mode === "reset" ? "New password" : "Password"}
          />
        )}
        {mode === "register" && !forCompany && (
          <label className="access-company-choice">
            <input type="checkbox" checked={companySetup} disabled={task.busy}
              onChange={e => setCompanySetup(e.target.checked)} />
            <span>Join or create a company after signup</span>
          </label>
        )}
        {mode === "login" && (
          <button
            className="account-link forgot-link"
            type="button"
            disabled={task.busy}
            onClick={() => change("forgot")}
          >
            Forgot password?
          </button>
        )}
        {notice && (
          <div className="account-success" role="status">
            <Check size={18} />
            {notice}
          </div>
        )}
        <ErrorMessage message={task.error} />
        <button className="account-primary" disabled={task.busy}>
          {task.busy
            ? "Just a moment…"
            : mode === "login"
              ? "Sign in"
              : mode === "register"
                ? "Create account"
                : mode === "forgot"
                  ? "Send reset code"
                  : "Reset password"}
          <ArrowRight size={18} />
        </button>
      </form>
      {(mode === "forgot" || mode === "reset") && (
        <button
          className="account-link back-link"
          onClick={() => change("login")}
        >
          <ArrowLeft size={15} />
          Back to sign in
        </button>
      )}
    </AccountLayout>
  );
}
