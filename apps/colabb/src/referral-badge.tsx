import { useId } from "react";
import "./brand/referral-badge.css";

export function ReferralBadge({
  tier,
  compact = false,
}: {
  tier?: string;
  compact?: boolean;
}) {
  const metal = useId().replace(/:/g, "");
  if (tier !== "verified" && tier !== "platinum") return null;
  const platinum = tier === "platinum";
  const label = platinum ? "Platinum Company" : "Community verified";
  const explanation = `${label}: helped ${platinum ? "10" : "3"} separate companies complete onboarding on Colabb. Community recognition, not verification of trade licenses or certifications.`;
  return (
    <span
      className={`referral-badge referral-badge--${tier}${compact ? " referral-badge--compact" : ""}`}
      title={explanation}
      role="img"
      aria-label={explanation}
    >
      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
        {platinum && (
          <defs>
            <linearGradient id={metal} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#f5f9ff" />
              <stop offset=".3" stopColor="#b5c5d8" />
              <stop offset=".49" stopColor="#eef5ff" />
              <stop offset=".51" stopColor="#8a9eb7" />
              <stop offset="1" stopColor="#d8e4f2" />
            </linearGradient>
          </defs>
        )}
        <path
          d="m12 1.5 2.5 1.7 3-.1 1.4 2.7 2.6 1.4-.1 3 1.6 2.5-1.6 2.5.1 3-2.6 1.4-1.4 2.7-3-.1L12 23l-2.5-1.7-3 .1-1.4-2.7-2.6-1.4.1-3L1 12l1.6-2.5-.1-3 2.6-1.4 1.4-2.7 3 .1Z"
          fill={platinum ? `url(#${metal})` : "currentColor"}
          stroke={platinum ? "#6a8097" : "none"}
          strokeWidth=".7"
        />
        {platinum && (
          <path
            d="m12 4 2 1.3 2.3-.1 1.1 2 2 1.1-.1 2.3 1.3 2-1.3 2 .1 2.3-2 1.1-1.1 2-2.3-.1-2 1.3-2-1.3-2.3.1-1.1-2-2-1.1.1-2.3-1.3-2 1.3-2-.1-2.3 2-1.1 1.1-2 2.3.1Z"
            fill="none"
            stroke="#fff"
            strokeOpacity=".7"
            strokeWidth=".55"
          />
        )}
        <path
          d="m7.5 12 3 3 6-6"
          fill="none"
          stroke={platinum ? "#1e344b" : "white"}
          strokeWidth={platinum ? "2.5" : "2.2"}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      {!compact && <span>{label}</span>}
    </span>
  );
}
