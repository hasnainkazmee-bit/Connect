import { useState } from "react";
import type { Company } from "./types";
const initials = (s: string) =>
  s
    .trim()
    .split(/\s+/)
    .map((x) => x[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
export function Logo({
  company: c,
  size = "",
}: {
  company: Company;
  size?: string;
}) {
  const [failedUrl, setFailedUrl] = useState("");
  const imageUrl = c.logo_url && c.logo_url !== failedUrl ? c.logo_url : "";
  return (
    <span
      className={"company-logo " + size}
    >
      {imageUrl ? (
        <img
          src={imageUrl}
          alt=""
          referrerPolicy="no-referrer"
          onError={() => setFailedUrl(imageUrl)}
          style={{
            width: "100%",
            height: "100%",
            objectFit: "contain",
            background: "white",
            borderRadius: "inherit",
          }}
        />
      ) : <span className="company-logo-initials" aria-hidden="true">{initials(c.name) || "C"}</span>}
    </span>
  );
}
export function Avatar({ name }: { name: string }) {
  return <span className="avatar">{initials(name)}</span>;
}
