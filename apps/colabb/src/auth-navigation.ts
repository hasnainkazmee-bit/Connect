import { sunhubReturnTo } from "./sunhub-auth";

export function authReturnTo(value?: string | null) {
  const destination = sunhubReturnTo(value || "/network");
  // Authentication and temporary action pages are never resume destinations.
  return /^\/(signin|signup|actions)(?:\/|\?|#|$)/.test(destination)
    ? "/network"
    : destination;
}

export function authPath(
  mode: "login" | "register" = "login",
  returnTo?: string | null,
) {
  const path = mode === "register" ? "/signup" : "/signin";
  const destination = authReturnTo(returnTo);
  return destination === "/network" || destination === "/"
    ? path
    : path + "?" + new URLSearchParams({ returnTo: destination });
}
