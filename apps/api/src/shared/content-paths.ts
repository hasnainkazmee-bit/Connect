type CompanyAddress = {
  username?: string | null;
  slug?: string | null;
  id?: string;
};

export function companyContentPath(
  company: CompanyAddress,
  kind: "posts" | "projects",
  id: string,
) {
  const username = company.username || company.slug || company.id;
  if (!username) throw new Error("A company address is required.");
  return `/${encodeURIComponent(username)}/${kind}/${encodeURIComponent(id)}`;
}

// The Network namespace remains an alias for links shared before company URLs.
export function companyPostRoute(input: string) {
  const match = input
    .split(/[?#]/)[0]
    .match(
      /^\/([^/]+)\/posts\/([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/i,
    );
  if (!match || match[1] === "network") return null;
  try {
    return { username: decodeURIComponent(match[1]), id: match[2] };
  } catch {
    return null;
  }
}

export const isNetworkPage = (path: string) =>
  /^\/network(?:\/|$)/.test(path) || !!companyPostRoute(path);
