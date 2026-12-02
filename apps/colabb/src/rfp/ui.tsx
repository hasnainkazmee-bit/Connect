import React from "react";
import { Link } from "react-router-dom";
import { FileText, Building2 } from "lucide-react";
import type { RfpCompany } from "../../../api/src/shared/rfp";
export function Button({
  children,
  to,
  variant = "secondary",
  className = "",
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  to?: string;
  variant?: "primary" | "secondary" | "quiet" | "outline";
  children?: React.ReactNode;
}) {
  const cls = `btn ${variant} ${className}`;
  return to ? (
    <Link to={to} className={cls}>
      {children}
    </Link>
  ) : (
    <button type="button" className={cls} {...props}>
      {children}
    </button>
  );
}
export function Card({
  children,
  className = "",
  ...props
}: React.HTMLAttributes<HTMLElement>) {
  return (
    <section className={`card ${className}`} {...props}>
      {children}
    </section>
  );
}
export function Field({
  label,
  hint,
  error,
  children,
  optional = false,
}: {
  label: string;
  hint?: string;
  error?: string;
  children: React.ReactNode;
  optional?: boolean;
}) {
  return (
    <label className={`field ${error ? "invalid" : ""}`}>
      <span className="field-label">
        {label}
        {optional && <small>Optional</small>}
      </span>
      {children}
      {hint && <small className="muted">{hint}</small>}
      {error && <small className="error">{error}</small>}
    </label>
  );
}
export function PageHeading({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {action}
    </div>
  );
}
export function Badge({
  children,
  kind = "neutral",
}: {
  children: React.ReactNode;
  kind?: string;
}) {
  return (
    <span className={`badge ${kind}`}>
      {kind === "member" && <span className="brand-mark" />}
      {children}
    </span>
  );
}
export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="empty-state">
      <FileText size={30} />
      <h2>{title}</h2>
      <p>{description}</p>
      {action}
    </div>
  );
}
export function Tabs({
  items,
  value,
  onChange,
}: {
  items: { id: string; label: string; count?: number }[];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="tabs" role="tablist">
      {items.map((i) => (
        <button
          type="button"
          key={i.id}
          role="tab"
          aria-selected={value === i.id}
          className={value === i.id ? "active" : ""}
          onClick={() => onChange(i.id)}
        >
          {i.label}
          {i.count !== undefined && <span>{i.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function CompanyLogo({
  company,
  size = 44,
}: {
  company: RfpCompany;
  size?: number;
}) {
  return (
    <span className="company-logo" style={{ width: size, height: size }}>
      {company.logo_url ? (
        <img src={company.logo_url} alt="" loading="lazy" />
      ) : (
        <Building2 size={22} />
      )}
    </span>
  );
}
export function CompanyIdentity({
  company,
  detail,
}: {
  company: RfpCompany;
  detail?: string;
}) {
  return (
    <div className="identity">
      <CompanyLogo company={company} />
      <div>
        <Link className="identity-name" to={`/company/${company.id}`}>
          {company.name}
        </Link>
        <p>{detail || company.type}</p>
      </div>
    </div>
  );
}
