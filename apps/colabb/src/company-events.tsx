import type { CompanyEvent } from "./types";
import "./brand/company-events.css";

export function isReplusEvent(event: CompanyEvent): boolean {
  return event.key === "replus-2026" && event.name === "RE+" && event.year === 2026;
}

export function ReplusBadge() {
  return (
    <svg className="replus-badge" viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <rect x="1" y="1" width="62" height="62" rx="4" fill="#172c38" />
      <path d="M1 1h62v7H1z" fill="#ff6a00" />
      <text x="32" y="36" textAnchor="middle" fill="#fff" fontFamily="Manrope, Arial, sans-serif" fontSize="25" fontWeight="850" letterSpacing="-1.4">RE+</text>
      <text x="32" y="52" textAnchor="middle" fill="#ff6a00" fontFamily="Manrope, Arial, sans-serif" fontSize="11" fontWeight="850">2026</text>
    </svg>
  );
}

export function CompanyEvents({
  events = [],
  compact = false,
}: {
  events?: CompanyEvent[];
  compact?: boolean;
}) {
  if (!events.length) return null;
  return (
    <div
      className={"company-events" + (compact ? " company-events-compact" : "")}
      aria-label="Events attended"
    >
      {events.map((event) => (
        <a
          className="company-event"
          key={event.key}
          href={event.website}
          target="_blank"
          rel="noreferrer"
          aria-label={`Attended ${event.name} ${event.year} — event website`}
        >
          {isReplusEvent(event) ? (
            <ReplusBadge />
          ) : event.logo_path ? (
            <span className="company-event-logo">
              <img src={event.logo_path} alt="" width={66} height={36} />
            </span>
          ) : null}
          <span className="company-event-copy">
            <span>
              Attended{" "}
              <strong>
                {event.name} {event.year}
              </strong>
            </span>
            {!compact && (
              <small>
                {
                  {
                    attendee: "Attendee",
                    exhibitor: "Exhibitor",
                    sponsor: "Sponsor",
                    speaker: "Speaker",
                  }[event.participation]
                }
              </small>
            )}
          </span>
        </a>
      ))}
    </div>
  );
}
