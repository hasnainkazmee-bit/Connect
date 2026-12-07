import type { Credential } from "./types";
import "./brand/certification-badge.css";

type Certification = Pick<Credential, "category" | "scope" | "title"> & {
  organization?: string;
  valid_until?: string | null;
};

export function isNabcepPersonnel(credential: Certification): boolean {
  return credential.scope === "personnel" &&
    credential.organization?.trim().toUpperCase() === "NABCEP" &&
    (credential.category === "certification" || credential.category === "qualification") &&
    (!credential.valid_until || credential.valid_until.slice(0, 10) >= new Date().toISOString().slice(0, 10));
}

export function isCompanyCertification(credential: Certification): boolean {
  return (credential.category === "certification" || credential.category === "qualification") &&
    credential.scope === "company" &&
    /certif/i.test(credential.title) &&
    (!credential.valid_until || credential.valid_until.slice(0, 10) >= new Date().toISOString().slice(0, 10));
}

// The mark names the record type. The credential name and evidence source must
// remain visible beside it; this is not a Colabb or issuer verification seal.
export function CertificationBadge({ className = "" }: { className?: string }) {
  return (
    <svg
      className={"certification-badge " + className}
      viewBox="0 0 64 64"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="1" y="1" width="62" height="62" rx="4" fill="#172c38" />
      <path d="M1 1h62v7H1z" fill="#ff6a00" />
      <path d="M22 17l9 5-9 5zm20 0l-9 5 9 5z" fill="#ff6a00" />
      <text x="32" y="43" textAnchor="middle" fill="#fff" fontFamily="Manrope, Arial, sans-serif" fontSize="9.4" fontWeight="800" letterSpacing="-.15">CERTIFIED</text>
      <path d="M16 49h32" stroke="#ff6a00" strokeWidth="2" />
    </svg>
  );
}

// This denotes a record about NABCEP-qualified people, not company accreditation.
export function NabcepPersonnelBadge() {
  return (
    <svg className="certification-badge" viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <rect x="1" y="1" width="62" height="62" rx="4" fill="#172c38" />
      <path d="M1 1h62v7H1z" fill="#ff6a00" />
      <text x="32" y="39" textAnchor="middle" fill="#fff" fontFamily="Manrope, Arial, sans-serif" fontSize="12.2" fontWeight="850" letterSpacing="-.5">NABCEP</text>
      <path d="M14 47h36" stroke="#ff6a00" strokeWidth="2" />
    </svg>
  );
}
