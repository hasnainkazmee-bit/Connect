import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowRight, Eye, EyeOff, LoaderCircle } from "lucide-react";
import { api, post } from "./api";
import { Logo } from "./identity";
import { useApp } from "./context";
import { FormError, useAction } from "./management";
import type { Company, Session } from "./types";
import "./brand/team-access.css";

type Invite = Company & {
  invited_by_name: string;
  email: string;
  account_exists: boolean;
  emailMatches: boolean | null;
};
export function TeamInvitePage() {
  const { token } = useParams();
  const navigate = useNavigate();
  const { session, setSession, refresh, signIn } = useApp();
  const [invite, setInvite] = useState<Invite | null>(null);
  const [loadError, setLoadError] = useState("");
  const [visible, setVisible] = useState(false);
  const task = useAction();
  useEffect(() => {
    let current = true;
    setInvite(null);
    setLoadError("");
    api<Invite>("/team/invites/preview/" + token)
      .then((v) => {
        if (current) setInvite(v);
      })
      .catch((e) => {
        if (current) setLoadError(e.message);
      });
    return () => {
      current = false;
    };
  }, [token, session.user?.id]);
  async function joined(value: Session) {
    setSession(value);
    refresh();
    navigate("/network", { replace: true });
  }
  return (
    <section className="invite-simple">
      {loadError ? (
        <>
          <h1>This invitation isn’t available.</h1>
          <FormError error={loadError} />
          <Link className="button" to="/join-company">
            Find your company
          </Link>
        </>
      ) : !invite ? (
        <LoaderCircle className="spin" aria-label="Loading invitation" />
      ) : (
        <>
          <Logo company={invite} />
          <h1>
            {invite.invited_by_name} invited you to join {invite.name}.
          </h1>
          <p>
            {!session.user && !invite.account_exists
              ? "Create your password to join the team."
              : "Join the team with your own Colabb account."}
          </p>
          <p className="invite-email">{invite.email}</p>
          <FormError error={task.error} />
          {session.user ? (
            invite.emailMatches ? (
              <button
                className="button primary"
                disabled={task.busy}
                onClick={() =>
                  void task.run(async () =>
                    joined(await post("/team/invites/" + token + "/accept")),
                  )
                }
              >
                {task.busy ? "Joining…" : `Join ${invite.name}`}
                <ArrowRight size={17} />
              </button>
            ) : (
              <>
                <p>
                  You’re signed in as {session.user.email}. Use {invite.email}{" "}
                  to accept this invitation.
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
                      signIn("/invite/" + token, "login");
                    })
                  }
                >
                  Switch account
                </button>
              </>
            )
          ) : invite.account_exists ? (
            <button
              className="button primary"
              onClick={() => signIn("/invite/" + token, "login")}
            >
              Sign in to join
              <ArrowRight size={17} />
            </button>
          ) : (
            <>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const password = new FormData(e.currentTarget).get(
                    "password",
                  );
                  void task.run(async () =>
                    joined(
                      await post("/team/invites/" + token + "/register", {
                        password,
                      }),
                    ),
                  );
                }}
              >
                <label>
                  Create password
                  <span className="password-wrap">
                    <input
                      name="password"
                      aria-label="Create password"
                      type={visible ? "text" : "password"}
                      autoComplete="new-password"
                      minLength={12}
                      maxLength={128}
                      required
                    />
                    <button
                      type="button"
                      aria-label={visible ? "Hide password" : "Show password"}
                      onClick={() => setVisible((v) => !v)}
                    >
                      {visible ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  </span>
                  <small>Use at least 12 characters.</small>
                </label>
                <button className="button primary" disabled={task.busy}>
                  {task.busy ? "Joining…" : "Create password and join"}
                  <ArrowRight size={17} />
                </button>
              </form>
              <button
                className="text-button"
                onClick={() => signIn("/invite/" + token, "login")}
              >
                Already have an account? Sign in
              </button>
            </>
          )}
        </>
      )}
    </section>
  );
}
