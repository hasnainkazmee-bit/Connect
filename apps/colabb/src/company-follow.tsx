import { useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { useApp } from "./context";
import { useNetworkResource } from "./network/common";
import { networkError, networkPost } from "./network/client";
import type { NetworkBootstrap } from "./network/types";

/** Shared social state for a directory or profile; one bootstrap request per page. */
export function useCompanyFollowing() {
  const { session, signIn, toast } = useApp();
  const location = useLocation();
  const bootstrap = useNetworkResource<NetworkBootstrap>(
    "/bootstrap",
    `${session.user?.id || ""}:${session.activeCompanyId || ""}`,
  );
  const [busy, setBusy] = useState("");
  const scope = `${session.user?.id || ""}:${session.activeCompanyId || ""}`;
  const currentScope = useRef(scope);
  currentScope.current = scope;
  const data =
    (bootstrap.data?.viewer.id ?? null) === (session.user?.id ?? null) &&
    (bootstrap.data?.viewer.company?.id || null) ===
      (session.activeCompanyId || null)
      ? bootstrap.data
      : null;
  async function toggle(id: string) {
    if (!session.user) {
      signIn(location.pathname + location.search + location.hash, "register");
      return;
    }
    if (busy) return;
    if (!data || bootstrap.loading) {
      bootstrap.retry();
      toast("Your follow settings are loading. Please try again.");
      return;
    }
    // Following is personal to this user and active company. All verified
    // company members may follow, even when they cannot publish company posts.
    if (!data.viewer.email_verified) {
      toast("Verify your email before following companies.");
      return;
    }
    if (session.user.account_type === "individual" && data.viewer.company) {
      toast("Switch to a company account to follow companies.");
      return;
    }
    if (data.viewer.company?.id === id) return;
    const following = !data.following_company_ids.includes(id);
    const requestScope = scope;
    setBusy(id);
    try {
      await networkPost(`/companies/${encodeURIComponent(id)}/follow`, {
        following,
      });
      if (currentScope.current !== requestScope) return;
      bootstrap.setData((current) =>
        current
          ? {
              ...current,
              following_company_ids: following
                ? [...new Set([...current.following_company_ids, id])]
                : current.following_company_ids.filter((value) => value !== id),
            }
          : current,
      );
      toast(
        following
          ? "Company followed. Its posts will appear in your Network feed."
          : "Company unfollowed.",
      );
      return true;
    } catch (error) {
      if (currentScope.current === requestScope) toast(networkError(error));
    } finally {
      setBusy("");
    }
  }
  return {
    bootstrap: { ...bootstrap, data },
    busy,
    loading: !!session.user && bootstrap.loading,
    following: data?.following_company_ids || [],
    toggle,
  };
}
