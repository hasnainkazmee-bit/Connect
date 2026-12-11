import { Link } from "react-router-dom";
import { ArrowUpRight, BadgeCheck } from "lucide-react";
import "./brand/get-verified-link.css";

export function GetVerifiedLink({
  compact = false,
  className = "",
  onClick,
}: {
  compact?: boolean;
  className?: string;
  onClick?: () => void;
}) {
  return (
    <Link
      to="/invite-to-colabb"
      className={`get-verified-link${compact ? " is-compact" : ""} ${className}`}
      onClick={onClick}
    >
      <span className="get-verified-mark" aria-hidden="true">
        <BadgeCheck size={22} />
      </span>
      <span>
        Get Verified
        {!compact && <small>Invite 3 companies. Earn your tick.</small>}
      </span>
      {!compact && (
        <ArrowUpRight
          className="get-verified-arrow"
          size={15}
          aria-hidden="true"
        />
      )}
    </Link>
  );
}
