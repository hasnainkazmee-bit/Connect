import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowRight, LoaderCircle } from "lucide-react";
import { api, post } from "./api";
import { useApp } from "./context";
import { Logo } from "./identity";
import { FormError, useAction } from "./management";
import type { Company, Session } from "./types";
import "./brand/team-access.css";

type Welcome = {
  company: Company;
  invitation: {
    role: string;
    job_title: string;
    invited_by_name: string | null;
  } | null;
  member: boolean;
};
export function JoinCompanyPage() {
  const { username } = useParams();
  const navigate = useNavigate();
  const { session, setSession, refresh, revision, signIn } = useApp();
  const [welcome, setWelcome] = useState<Welcome | null>(null),
    [error, setError] = useState("");
  const task = useAction();
  useEffect(() => {
    let current = true;
    api<Welcome>("/join/" + encodeURIComponent(username || ""))
      .then((v) => {
        if (current) setWelcome(v);
      })
      .catch((e) => {
        if (current) setError(e.message);
      });
    return () => {
      current = false;
    };
  }, [username, session.user?.id, revision]);
  return (
    <section className="invite-simple">
      {error ? (
        <>
          <h1>This company link isn’t available.</h1>
          <FormError error={error} />
          <Link to="/join-company">Find your company</Link>
        </>
      ) : !welcome ? (
        <LoaderCircle className="spin" aria-label="Loading invitation" />
      ) : (
        <>
          <Logo company={welcome.company} />
          <h1>
            {welcome.member
              ? `You’re on the ${welcome.company.name} team.`
              : welcome.invitation
                ? `${welcome.invitation.invited_by_name || "Your team"} invited you to join ${welcome.company.name}.`
                : `Join ${welcome.company.name}.`}
          </h1>
          <FormError error={task.error} />
          {!session.user ? (
            <>
              <p>
                Open the invitation in your email to create your password, or
                sign in with your invited email.
              </p>
              <button
                className="button primary"
                onClick={() => signIn("/join/" + username, "login")}
              >
                Sign in
                <ArrowRight size={17} />
              </button>
            </>
          ) : welcome.member || welcome.invitation ? (
            <>
              <p>{session.user.email}</p>
              <button
                className="button primary"
                disabled={task.busy}
                onClick={() =>
                  void task.run(async () => {
                    setSession(
                      welcome.member
                        ? await post<Session>("/session/company", {
                            companyId: welcome.company.id,
                          })
                        : await post<Session>("/join/" + username + "/accept"),
                    );
                    refresh();
                    navigate("/network");
                  })
                }
              >
                {task.busy
                  ? "Opening…"
                  : welcome.member
                    ? "Open team"
                    : `Join ${welcome.company.name}`}
                <ArrowRight size={17} />
              </button>
            </>
          ) : (
            <>
              <p>
                You don’t have a pending invitation for {session.user.email}.
                Find your company to request access from its team.
              </p>
              <Link
                className="button primary"
                to={"/join-company?company=" + welcome.company.id}
              >
                Request to join
                <ArrowRight size={17} />
              </Link>
            </>
          )}
        </>
      )}
    </section>
  );
}
