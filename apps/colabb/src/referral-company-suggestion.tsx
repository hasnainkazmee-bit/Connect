import { useEffect, useState } from "react";
import { Building2, Check } from "lucide-react";
import { api } from "./api";
import { Logo } from "./identity";
import type { Company } from "./types";

export function ReferralCompanySuggestion({
  email,
  value,
  onChange,
  disabled,
}: {
  email: string;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
}) {
  const domain =
    email
      .trim()
      .toLowerCase()
      .match(/^[^\s@]+@((?:[a-z0-9-]+\.)+[a-z0-9-]+)$/)?.[1] || "";
  const [result, setResult] = useState<{
    domain: string;
    companies: Company[];
  } | null>(null);
  const [failed, setFailed] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    setResult(null);
    setFailed("");
    if (!domain) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void api<{ domain: string; companies: Company[] }>(
        "/referrals/company-suggestions?domain=" + encodeURIComponent(domain),
        { signal: controller.signal },
      )
        .then((data) => {
          if (!controller.signal.aborted) setResult(data);
        })
        .catch(() => {
          if (!controller.signal.aborted) setFailed(domain);
        });
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [domain, retry]);

  if (!domain) return null;
  if (failed === domain)
    return (
      <p className="referrals-match-note" role="status">
        Company lookup is unavailable. You can still invite them.{" "}
        <button
          type="button"
          className="referrals-text-button"
          onClick={() => setRetry((v) => v + 1)}
        >
          Retry
        </button>
      </p>
    );
  if (result?.domain !== domain)
    return (
      <p className="referrals-match-note" role="status">
        Finding their company…
      </p>
    );
  if (!result.companies.length)
    return (
      <p className="referrals-match-note" role="status">
        No company match yet. They can find or create theirs when joining.
      </p>
    );
  const selected = result.companies.find((c) => c.id === value);
  const preview = selected || result.companies[0];
  return (
    <div className="referrals-company-match">
      <div className="referrals-match-identity">
        {value === "none" ? (
          <span className="referrals-match-icon">
            <Building2 size={21} />
          </span>
        ) : (
          <Logo company={preview} size="tiny" />
        )}
        <div>
          <small>
            {value === "none"
              ? "COMPANY NOT CONFIRMED"
              : "MATCHED TO " + domain}
          </small>
          <strong>
            {value === "none" ? "They’ll choose their company" : preview.name}
          </strong>
        </div>
        {selected && <Check size={17} aria-label="Company confirmed" />}
      </div>
      <label htmlFor="referral-company-match">
        {result.companies.length === 1
          ? "Do they belong to this company?"
          : "Which company do they belong to?"}
        <select
          id="referral-company-match"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          required
        >
          <option value="" disabled>
            Select an answer
          </option>
          {result.companies.map((c) => (
            <option key={c.id} value={c.id}>
              {result.companies.length === 1 ? "Yes, " : ""}
              {c.name}
            </option>
          ))}
          <option value="none">No / I’m not sure</option>
        </select>
      </label>
      {selected?.listing_status === "managed" && (
        <p className="referrals-match-note">
          This company is already on Colabb. A new teammate can join, but it
          won’t count toward your referral goal.
        </p>
      )}
    </div>
  );
}
