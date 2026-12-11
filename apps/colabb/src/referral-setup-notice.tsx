import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { api } from "./api";
import { useApp } from "./context";
import "./brand/referral-setup-notice.css";

export function ReferralSetupNotice() {
  const { session, company, revision } = useApp();
  const location = useLocation();
  const [referral, setReferral] = useState<{
    name: string;
    qualified_at: string | null;
    progress_reason: string;
    active: boolean;
  } | null>(null);
  useEffect(() => {
    let active = true;
    setReferral(null);
    if (!session.user?.email_verified_at) return;
    api<{ referral: typeof referral }>("/referrals/status")
      .then((d) => {
        if (active) setReferral(d.referral);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [
    session.user?.id,
    session.user?.email_verified_at,
    company?.id,
    revision,
  ]);
  if (
    !referral?.active ||
    referral.qualified_at ||
    !session.user?.onboarding_completed_at ||
    /^\/(welcome|join-colabb|signin|signup|join-company)(\/|$)/.test(location.pathname)
  )
    return null;
  return (
    <aside className="referral-setup-notice">
      <span>
        You joined through {referral.name}.{" "}
        {referral.progress_reason ||
          "Finish your company profile to complete the referral."}
      </span>
      <Link to={company ? "/settings/profile/overview" : "/join-company"}>
        {company ? "Complete company profile" : "Set up your company"} →
      </Link>
    </aside>
  );
}
