// Reading never requires an account. Personal tools and authoring routes do.
export function isPublicNetworkPath(input: string) {
  const path =
    input
      .split(/[?#]/)[0]
      .replace(/^\/network(?=\/|$)/, "")
      .replace(/\/$/, "") || "/";
  return (
    ["/", "/communities", "/rfps"].includes(path) ||
    /^\/(posts|companies|communities|files|rfps)\/[0-9a-f-]{36}$/i.test(path)
  );
}
