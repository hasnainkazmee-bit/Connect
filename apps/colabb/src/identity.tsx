import { useState } from "react";
import { Link } from "react-router-dom";
import type { MemberIdentity } from "../../api/src/shared/member-profile";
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
    <span className={"company-logo " + size}>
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
      ) : (
        <span className="company-logo-initials" aria-hidden="true">
          {initials(c.name) || "C"}
        </span>
      )}
    </span>
  );
}
export function Avatar({
  name,
  imageUrl,
  className = "",
}: {
  name: string;
  imageUrl?: string | null;
  className?: string;
}) {
  const [failed, setFailed] = useState("");
  return (
    <span className={`avatar ${className}`} aria-hidden="true">
      {imageUrl && imageUrl !== failed ? (
        <img
          src={imageUrl}
          alt=""
          loading="lazy"
          onError={() => setFailed(imageUrl)}
          style={{
            width: "100%",
            height: "100%",
            objectFit: "cover",
            borderRadius: "inherit",
          }}
        />
      ) : (
        initials(name)
      )}
    </span>
  );
}
export function MemberName({
  person,
}: {
  person: Pick<MemberIdentity, "name" | "profile_url">;
}) {
  return person.profile_url ? (
    <Link className="member-name-link" to={person.profile_url}>
      {person.name}
    </Link>
  ) : (
    <>{person.name}</>
  );
}
