/** Use the address bar, never the reverse proxy's upstream Host, for this move. */
export function canonicalColabbLocation(href: string): string | null {
  const url = new URL(href);
  if (
    url.hostname !== "connect.sunhubapp.com" ||
    !/^https?:$/.test(url.protocol)
  )
    return null;
  return "https://colabb.sunhub.com" + url.pathname + url.search + url.hash;
}
