import { useEffect, useRef, useState } from "react";
import { api } from "./api";
import type { Company } from "./types";

type Site = {
  appOrigin: string;
  profileDomain: string;
  subdomainsEnabled: boolean;
  profileUsername: string | null;
};
let sitePromise: Promise<Site> | undefined;
export function useSite() {
  const [site, setSite] = useState<Site>({
    appOrigin: location.origin,
    profileDomain: location.hostname,
    subdomainsEnabled: false,
    profileUsername: null,
  });
  useEffect(() => {
    sitePromise ||= api<Site>("/site");
    sitePromise.then(setSite).catch(() => {
      sitePromise = undefined;
    });
  }, []);
  return site;
}
export function publicProfileUrl(c: Company, site: Site) {
  return (
    site.appOrigin + (c.username ? "/" + c.username : "/company/" + c.slug)
  );
}
export function useAction() {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const lock = useRef(false);
  async function run(fn: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return { busy, error, setError, run };
}
export function FormError({ error }: { error: string }) {
  return error ? (
    <div className="manage-error" role="alert">
      {error}
    </div>
  ) : null;
}
