import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import {
  Link,
  NavLink,
  Navigate,
  useParams,
  useNavigate,
  useSearchParams,
} from "react-router-dom";
import {
  ArrowUpRight,
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  FileBadge,
  ImagePlus,
  MapPin,
  Plus,
  Users,
  Wrench,
  BriefcaseBusiness,
  CalendarDays,
  ChevronDown,
  X,
} from "lucide-react";
import { api } from "./api";
import { companyTypes } from "../../api/src/shared/company-types";
import { useApp } from "./context";
import { Logo } from "./identity";
import "./brand/social-company-workspace.css";
import {
  AchievementEditor,
  BrandEditor,
  FormError,
  TagInput,
  TeamManager,
  UsernameField,
  useUnsavedChanges,
} from "./management";
import { ProfileRecords } from "./profile-records";
import { ProfileProjects } from "./profile-projects";
import type { Company, Profile, Session, WorkSettings } from "./types";

type Work = {
  work_settings?: WorkSettings | null;
  trades: string[];
  project_types: string[];
  availability: string;
  crew_size: string;
  capacity: string;
  license_details: string;
  insurance_details: string;
};
type Provider = Company & Work;
const sections = [
  { id: "overview", title: "Company information", icon: Building2 },
  { id: "services", title: "Services & project types", icon: Wrench },
  { id: "coverage", title: "Areas & availability", icon: MapPin },
  { id: "photos", title: "Logo & cover photo", icon: ImagePlus },
  { id: "credentials", title: "Licenses & certifications", icon: FileBadge },
  { id: "portfolio", title: "Projects", icon: BriefcaseBusiness },
  { id: "team", title: "Your team", icon: Users },
];
const profilePath = (c: Company) => "/" + (c.username || c.slug);
export function CompanyProfileEditorPage() {
  const { company, admin, revision, open, refresh } = useApp();
  const { section = "overview", "*": subpage = "" } = useParams();
  const navigate = useNavigate();
  const [search] = useSearchParams();
  const [data, setData] = useState<{
    profile: Profile;
    provider: Provider;
  } | null>(null);
  const [error, setError] = useState("");
  const [draftPreview, setDraftPreview] = useState<Provider | null>(null);
  useEffect(() => setDraftPreview(null), [company?.id, section, revision]);
  useEffect(() => {
    if (!company) return;
    let active = true;
    setError("");
    Promise.all([
      api<Profile>("/companies/" + company.id),
      api<{ provider: Provider }>("/jobs/providers/" + company.id),
    ])
      .then(([profile, p]) => {
        if (active) setData({ profile, provider: p.provider });
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [company?.id, revision]);
  if (!company) return null;
  if (!admin)
    return (
      <div className="profile-workspace">
        <h1>Your company profile</h1>
        <p>
          Ask your company owner or an administrator to update this profile.
        </p>
        <Link className="button" to={profilePath(company)}>
          View company profile
        </Link>
      </div>
    );
  if (!sections.some((s) => s.id === section))
    return <Navigate to="/settings/profile/overview" replace />;
  if (error && !data)
    return (
      <div className="profile-workspace">
        <FormError error={error} />
        <button className="button" onClick={refresh}>
          Try again
        </button>
      </div>
    );
  if (!data || data.provider.id !== company.id)
    return (
      <div className="profile-workspace" role="status">
        Loading your company profile…
      </div>
    );
  const c = data.provider;
  const complete: Record<string, boolean> = {
    overview: !!(c.description && c.tagline && c.website),
    services: !!(c.services.length && c.project_types.length),
    coverage: !!(c.location && c.service_areas.length),
    photos: !!c.logo_url,
    credentials: !!(
      data.profile.licenses?.length ||
      data.profile.insurance?.length ||
      c.license_details ||
      data.profile.credentials?.length ||
      data.profile.achievements.length
    ),
    portfolio: data.profile.projects.length > 0,
    team: data.profile.team.length > 1,
  };
  const preview = draftPreview?.id === c.id ? draftPreview : c;
  const completeCount = Object.values(complete).filter(Boolean).length;
  return (
    <div className="profile-workspace social-company-editor">
      <Link className="company-editor-back" to={profilePath(c)}>
        <ArrowLeft size={17} />
        View company page
      </Link>
      <header className="profile-workspace-heading">
        <div>
          <h1>Edit company profile</h1>
          <p>Changes appear on your company page after you save.</p>
        </div>
        <Link className="button" to={profilePath(c)}>
          View public profile <ArrowUpRight size={18} />
        </Link>
      </header>
      {search.get("claimed") === "1" && (
        <div className="claim-complete-banner" role="status">
          <Check size={22} />
          <div>
            <strong>You now manage {c.name}.</strong>
            <p>
              Your existing information is here. Start by checking your company
              details, services, and areas served.
            </p>
          </div>
        </div>
      )}
      <div className="profile-workspace-layout">
        <aside className="profile-workspace-sidebar">
          <div className="workspace-company">
            <Logo company={c} />
            <div>
              <strong>{c.name}</strong>
              <span>{c.location || c.type}</span>
            </div>
          </div>
          <label className="workspace-mobile-sections">
            Edit section
            <select
              value={section}
              onChange={(e) => navigate("/settings/profile/" + e.target.value)}
            >
              {sections.map((s) => (
                <option value={s.id} key={s.id}>
                  {s.title}
                </option>
              ))}
            </select>
          </label>
          <nav aria-label="Profile sections">
            {sections.map(({ id, title, icon: Icon }) => (
              <NavLink
                key={id}
                to={"/settings/profile/" + id}
                className={({ isActive }) =>
                  isActive || (id === "overview" && section === "overview")
                    ? "active"
                    : ""
                }
              >
                <Icon size={20} />
                <span>{title}</span>
                {complete[id] && (
                  <Check
                    className="section-complete"
                    size={15}
                    aria-label="Details added"
                  />
                )}
              </NavLink>
            ))}
            <NavLink to="/invite-to-colabb"><Users size={20}/><span>Invite to Colabb</span></NavLink>
          </nav>
          <div className="company-private-progress">
            <h3>Your profile</h3>
            <p>
              {completeCount} of {sections.length} sections complete
            </p>
            <progress
              value={completeCount}
              max={sections.length}
              aria-label={`${completeCount} of ${sections.length} profile sections complete`}
            />
            <p>
              Specific details help companies discover you for relevant work.
              This guidance is only visible to your team.
            </p>
          </div>
        </aside>
        <section className="profile-workspace-main">
          <FormError error={error} />
          {["overview", "services", "coverage"].includes(section) && (
            <ProfileSectionForm
              key={c.id + section}
              provider={c}
              section={section}
              onPreview={setDraftPreview}
            />
          )}
          {section === "photos" && (
            <>
              <SectionHeading title="Logo & cover photo">
                Make your company easy to recognize. You can position and crop
                each image before saving.
              </SectionHeading>
              <div className="workspace-photo-grid">
                {(["logo", "cover"] as const).map((slot) => (
                  <section
                    className={"workspace-photo-card " + slot}
                    key={slot}
                  >
                    <div className="workspace-photo-preview">
                      {c[slot === "logo" ? "logo_url" : "cover_url"] &&
                      c[slot === "logo" ? "logo_url" : "cover_url"] !==
                        "/assets/solar.jpg" ? (
                        <img
                          src={c[slot === "logo" ? "logo_url" : "cover_url"]}
                          alt={
                            slot === "logo"
                              ? "Current company logo"
                              : "Current company cover"
                          }
                        />
                      ) : (
                        <ImagePlus size={34} />
                      )}
                    </div>
                    <h3>{slot === "logo" ? "Company logo" : "Cover photo"}</h3>
                    <p>
                      {slot === "logo"
                        ? "A square logo works best."
                        : "A photo of your team or completed work."}
                    </p>
                    <button
                      className="button"
                      onClick={() =>
                        open(<BrandEditor target={c} slot={slot} />)
                      }
                    >
                      <ImagePlus size={18} />
                      {slot === "logo" ? "Change logo" : "Change cover photo"}
                    </button>
                  </section>
                ))}
              </div>
            </>
          )}
          {section === "portfolio" && (
            <ProfileProjects
              projects={data.profile.projects}
              company={c}
              path={subpage}
            />
          )}
          {section === "credentials" && (
            <div className="workspace-records">
              <ProfileRecords
                profile={data.profile}
                company={c}
                legacyLicense={c.license_details}
                legacyInsurance={c.insurance_details}
              />
              {!subpage && (
                <>
                  <SectionHeading
                    title="Achievements"
                    action={
                      <button
                        className="button"
                        onClick={() => open(<AchievementEditor />)}
                      >
                        <Plus size={17} />
                        Add achievement
                      </button>
                    }
                  >
                    Add awards and company milestones.
                  </SectionHeading>
                  {data.profile.achievements.map((a) => (
                    <div className="workspace-record" key={a.id}>
                      <FileBadge size={20} />
                      <div>
                        <strong>{a.title}</strong>
                        <p>{[a.issuer, a.year].filter(Boolean).join(" · ")}</p>
                      </div>
                      <button
                        className="button"
                        onClick={() =>
                          open(<AchievementEditor achievement={a} />)
                        }
                      >
                        Edit
                      </button>
                    </div>
                  ))}
                </>
              )}
            </div>
          )}
          {section === "team" && (
            <>
              <SectionHeading title="Your team">
                Invite employees to help manage this company. Everyone uses
                their own login.
              </SectionHeading>
              <TeamManager />
            </>
          )}
        </section>
        <aside
          className="company-editor-preview"
          aria-label="Company profile preview"
        >
          <section>
            <p className="company-preview-eyebrow">Company page preview</p>
            {preview.cover_url &&
              !["/assets/solar.jpg", "/assets/office.jpg"].includes(
                preview.cover_url,
              ) && (
                <img
                  className="company-preview-cover"
                  src={preview.cover_url}
                  alt="Company cover"
                  onError={(e) => {
                    e.currentTarget.style.display = "none";
                  }}
                />
              )}
            <div className="company-preview-identity">
              <Logo company={preview} />
              <div>
                <h2>{preview.name}</h2>
                <p>
                  {[preview.type, preview.location].filter(Boolean).join(" · ")}
                </p>
              </div>
            </div>
            {preview.tagline && (
              <p className="company-preview-line">{preview.tagline}</p>
            )}
            {preview.services.length > 0 && (
              <div className="company-preview-services">
                {preview.services.slice(0, 4).map((service) => (
                  <span key={service}>
                    <Check size={14} />
                    {service}
                  </span>
                ))}
              </div>
            )}
            {preview.project_types.length > 0 && (
              <p className="company-preview-types">
                <BriefcaseBusiness size={16} />
                {preview.project_types.slice(0, 3).join(" · ")}
              </p>
            )}
            {preview.service_areas.length > 0 && (
              <p className="company-preview-types">
                <MapPin size={16} />
                {preview.service_areas.slice(0, 3).join(" · ")}
              </p>
            )}
            <Link className="company-preview-link" to={profilePath(c)}>
              View saved company page
              <ArrowRight size={14} />
            </Link>
          </section>
          <section className="company-preview-help">
            <h2>Make the right first impression.</h2>
            <p>
              Explain what you do, where you work and the experience you bring.
              Keep your services and availability current so companies know when
              to get in touch.
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}
function SectionHeading({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <header className="workspace-section-heading">
      <div>
        <h2>{title}</h2>
        <p>{children}</p>
      </div>
      {action}
    </header>
  );
}
function profileForm(c: Provider) {
  return {
    expectedCompanyId: c.id,
    name: c.name,
    username: c.username || "",
    tagline: c.tagline,
    description: c.description,
    type: c.type || "",
    location: c.location,
    services: c.services || [],
    service_areas: c.service_areas || [],
    audiences: c.audiences || [],
    phone: c.phone || "",
    website: c.website || "",
    employee_count: c.employee_count || "",
    established: c.established || null,
    workDetails: {
      trades: c.trades || [],
      projectTypes: c.project_types || [],
      availability: c.availability || "",
      crewSize: c.crew_size || "",
      capacity: c.capacity || "",
      licenseDetails: c.license_details || "",
      insuranceDetails: c.insurance_details || "",
      settings: c.work_settings || undefined,
    },
  };
}
const companySizes = [
  "1–10",
  "11–50",
  "51–200",
  "201–500",
  "501–1,000",
  "1,000+",
];
function ProfileSectionForm({
  provider,
  section,
  onPreview,
}: {
  provider: Provider;
  section: string;
  onPreview: (provider: Provider) => void;
}) {
  const { refresh, setSession } = useApp();
  const [form, setForm] = useState(() => profileForm(provider));
  useEffect(
    () =>
      onPreview({
        ...provider,
        ...form,
        established: form.established ?? undefined,
        project_types: form.workDetails.projectTypes,
        trades: form.workDetails.trades,
        availability: form.workDetails.availability,
        crew_size: form.workDetails.crewSize,
        capacity: form.workDetails.capacity,
      }),
    [form, provider, onPreview],
  );
  const [saved, setSaved] = useState(() =>
    JSON.stringify(profileForm(provider)),
  );
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [success, setSuccess] = useState(false);
  const [areaDraft, setAreaDraft] = useState("");
  const [areaError, setAreaError] = useState("");
  const dirty = JSON.stringify(form) !== saved || !!areaDraft.trim();
  const canConfirmAvailability =
    section === "coverage" &&
    !!form.workDetails.settings?.availability &&
    !dirty &&
    !success;
  useUnsavedChanges(dirty, busy);
  const update = <K extends keyof typeof form>(
    key: K,
    value: (typeof form)[K],
  ) => {
    setForm((f) => ({ ...f, [key]: value }));
    setSuccess(false);
  };
  const work = <K extends keyof typeof form.workDetails>(
    key: K,
    value: (typeof form.workDetails)[K],
  ) => {
    setForm((f) => ({ ...f, workDetails: { ...f.workDetails, [key]: value } }));
    setSuccess(false);
  };
  const updateSettings = (value: WorkSettings) => {
    setForm((f) => {
      const before = f.workDetails.settings || emptySettings;
      const next = { ...f.workDetails, settings: value };
      if (
        before.availability !== value.availability ||
        before.availableFrom !== value.availableFrom
      )
        next.availability =
          value.availability === "from_date"
            ? value.availableFrom
              ? `Available from ${value.availableFrom}`
              : ""
            : {
                "": "",
                accepting: "Accepting new work",
                limited: "Limited availability",
                unavailable: "Not taking new work",
              }[value.availability];
      if (
        before.crewCount !== value.crewCount ||
        before.peoplePerCrew !== value.peoplePerCrew
      )
        next.crewSize = [
          value.crewCount
            ? `${value.crewCount} ${value.crewCount === 1 ? "crew" : "crews"}`
            : "",
          value.peoplePerCrew ? `${value.peoplePerCrew} people per crew` : "",
        ]
          .filter(Boolean)
          .join(" · ");
      if (
        (before.capacityQuantity !== null || value.capacityQuantity !== null) &&
        (before.capacityQuantity !== value.capacityQuantity ||
          before.capacityUnit !== value.capacityUnit ||
          before.capacityPeriod !== value.capacityPeriod)
      )
        next.capacity = value.capacityQuantity
          ? `Up to ${value.capacityQuantity} ${value.capacityUnit} per ${value.capacityPeriod}`
          : "";
      return { ...f, workDetails: next };
    });
    setSuccess(false);
  };
  const areasWithDraft = () => {
    const area = areaDraft.trim();
    if (!area) return form.service_areas;
    if (
      form.service_areas.some(
        (v) => v.toLocaleLowerCase() === area.toLocaleLowerCase(),
      )
    ) {
      setAreaError("This area is already on your list.");
      return null;
    }
    if (form.service_areas.length >= 30) {
      setAreaError(
        "You can add up to 30 areas. Remove an area before adding another.",
      );
      return null;
    }
    if (area.length > 60) {
      setAreaError("Keep each area to 60 characters or fewer.");
      return null;
    }
    return [...form.service_areas, area];
  };
  const addArea = () => {
    const areas = areasWithDraft();
    if (!areas) return;
    update("service_areas", areas);
    setAreaDraft("");
    setAreaError("");
  };
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const areas =
      section === "coverage" ? areasWithDraft() : form.service_areas;
    if (!areas) return;
    const payload = { ...form, service_areas: areas };
    setBusy(true);
    setError("");
    try {
      await api("/companies/current/profile", {
        method: "PATCH",
        body: JSON.stringify({
          ...payload,
          username: form.username || undefined,
          confirmAvailability: section === "coverage",
        }),
      });
      setForm(payload);
      setSaved(JSON.stringify(payload));
      setAreaDraft("");
      setAreaError("");
      setSuccess(true);
      refresh();
      try {
        setSession(await api<Session>("/session"));
      } catch {
        /* Profile has already been saved; session refresh retries independently. */
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      className={
        "workspace-form" +
        (section === "coverage" ? " profile-coverage-form" : "")
      }
      onSubmit={save}
    >
      <fieldset className="profile-edit-fields" disabled={busy}>
        {section === "overview" && (
          <>
            <SectionHeading title="Company information">
              Introduce your company in your own words. These details appear on
              your public profile.
            </SectionHeading>
            <label>
              Company name
              <input
                value={form.name}
                onChange={(e) => update("name", e.target.value)}
                required
                minLength={2}
                maxLength={120}
                autoComplete="organization"
              />
            </label>
            <div className="workspace-field-pair">
              <label>
                Business type
                <select
                  aria-label="Business type"
                  aria-describedby="profile-type-help"
                  value={form.type}
                  onChange={(e) => update("type", e.target.value)}
                >
                  <option value="" disabled>
                    Choose business type
                  </option>
                  {form.type &&
                    !companyTypes.some(
                      (choice) => choice.value === form.type,
                    ) && (
                      <option value={form.type}>{form.type} (current)</option>
                    )}
                  {companyTypes.map(({ value, label }) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
                <small id="profile-type-help">
                  {companyTypes.find((choice) => choice.value === form.type)
                    ?.description ||
                    "Choose the option that best describes your main business."}
                </small>
              </label>
              <label>
                <span className="workspace-label">
                  Company size <small>Optional</small>
                </span>
                <select
                  value={form.employee_count}
                  onChange={(e) => update("employee_count", e.target.value)}
                >
                  <option value="">Select number of employees</option>
                  {form.employee_count &&
                    !companySizes.includes(form.employee_count) && (
                      <option value={form.employee_count}>
                        {form.employee_count} (current)
                      </option>
                    )}
                  {companySizes.map((v) => (
                    <option key={v} value={v}>
                      {v} employees
                    </option>
                  ))}
                </select>
                <small>Total employees across your company.</small>
              </label>
            </div>
            <label>
              Short introduction
              <input
                value={form.tagline}
                maxLength={200}
                onChange={(e) => update("tagline", e.target.value)}
                placeholder="e.g. Commercial solar installation and electrical services"
              />
              <small>A sentence customers see beside your company name.</small>
            </label>
            <label>
              Company overview
              <textarea
                value={form.description}
                onChange={(e) => update("description", e.target.value)}
                maxLength={3000}
                rows={7}
                placeholder="Describe the work you do, who you help, and your experience."
              />
              <small>
                {form.description.length.toLocaleString()} / 3,000 characters
              </small>
            </label>
            <div className="workspace-field-pair">
              <label>
                Website
                <input
                  type="url"
                  value={form.website}
                  onChange={(e) => update("website", e.target.value)}
                  placeholder="https://yourcompany.com"
                  maxLength={2000}
                />
              </label>
              <label>
                Business phone
                <input
                  type="tel"
                  value={form.phone}
                  onChange={(e) => update("phone", e.target.value)}
                  maxLength={40}
                  autoComplete="tel"
                />
              </label>
            </div>
            <label>
              <span className="workspace-label">
                Year founded <small>Optional</small>
              </span>
              <input
                type="number"
                min={1800}
                max={new Date().getFullYear()}
                value={form.established || ""}
                onChange={(e) =>
                  update(
                    "established",
                    e.target.value ? Number(e.target.value) : null,
                  )
                }
              />
            </label>
            <UsernameField
              value={form.username}
              current={provider.username}
              onChange={(v) => update("username", v)}
            />
          </>
        )}
        {section === "services" && (
          <>
            <SectionHeading title="Services & project types">
              Help customers find you for the right work. Choose the services
              you offer and add any that are missing.
            </SectionHeading>
            <TagInput
              label="Services you offer"
              values={form.services}
              onChange={(v) => update("services", v)}
              placeholder="e.g. Battery installation"
              suggestions={[
                "Solar installation",
                "Electrical services",
                "Battery storage",
                "Roofing",
                "Solar design",
                "Solar repairs & maintenance",
                "Equipment supply",
              ]}
            />
            <TagInput
              label="Project types"
              values={form.workDetails.projectTypes}
              onChange={(v) => work("projectTypes", v)}
              maxItems={12}
              maxLength={80}
              placeholder="e.g. Commercial rooftops"
              suggestions={[
                "Residential solar",
                "Commercial solar",
                "Industrial solar",
                "Utility-scale solar",
                "Battery storage",
                "EV charging",
              ]}
            />
            <TagInput
              label="Types of work"
              values={form.workDetails.trades}
              onChange={(v) => work("trades", v)}
              maxItems={12}
              maxLength={80}
              placeholder="Add a type of work"
              suggestions={[
                "Installation",
                "Electrical",
                "Roofing",
                "Design",
                "Engineering",
                "Service",
                "Equipment supply",
              ]}
            />
            <fieldset className="workspace-options">
              <legend>Customers you work with</legend>
              {["Residential", "Commercial", "Utility-scale"].map((v) => (
                <label key={v}>
                  <input
                    type="checkbox"
                    checked={form.audiences.includes(v)}
                    onChange={(e) =>
                      update(
                        "audiences",
                        e.target.checked
                          ? [...form.audiences, v]
                          : form.audiences.filter((x) => x !== v),
                      )
                    }
                  />
                  {v}
                </label>
              ))}
            </fieldset>
          </>
        )}
        {section === "coverage" && (
          <>
            <SectionHeading title="Areas & availability">
              Tell companies where you work and when you can start.
            </SectionHeading>
            <section
              className="coverage-section"
              aria-labelledby="coverage-location-heading"
            >
              <header className="coverage-section-heading">
                <MapPin size={21} aria-hidden="true" />
                <div>
                  <h3 id="coverage-location-heading">Where you work</h3>
                  <p>Add your base and the places you travel to for work.</p>
                </div>
              </header>
              <label>
                Based in
                <input
                  value={form.location}
                  onChange={(e) => update("location", e.target.value)}
                  maxLength={160}
                  autoComplete="address-level2"
                  placeholder="e.g. Cleveland, Ohio"
                />
                <small>
                  Your main office’s city and state. No street address needed.
                </small>
              </label>
              <fieldset className="coverage-areas">
                <legend>Areas you serve</legend>
                <p id="coverage-area-help">
                  Add a city, state, or region where you take jobs. Add a whole
                  state only if you serve all of it.
                </p>
                <div className="coverage-area-add">
                  <input
                    aria-label="Add a service area"
                    aria-describedby={
                      "coverage-area-help" +
                      (areaError ? " coverage-area-error" : "")
                    }
                    aria-invalid={!!areaError}
                    value={areaDraft}
                    maxLength={60}
                    placeholder="e.g. Cleveland, Ohio"
                    disabled={form.service_areas.length >= 30}
                    onChange={(e) => {
                      setAreaDraft(e.target.value);
                      setAreaError("");
                      setSuccess(false);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addArea();
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="button"
                    disabled={
                      !areaDraft.trim() || form.service_areas.length >= 30
                    }
                    onClick={addArea}
                  >
                    <Plus size={17} /> Add area
                  </button>
                </div>
                {areaError && (
                  <p
                    id="coverage-area-error"
                    className="coverage-field-error"
                    role="alert"
                  >
                    {areaError}
                  </p>
                )}
                {form.service_areas.length > 0 ? (
                  <ul
                    className="coverage-area-list"
                    aria-label="Areas you serve"
                  >
                    {form.service_areas.map((area, index) => (
                      <li key={area + index}>
                        <MapPin size={15} aria-hidden="true" />
                        <span>{area}</span>
                        <button
                          type="button"
                          aria-label={"Remove " + area}
                          onClick={() => {
                            update(
                              "service_areas",
                              form.service_areas.filter((_, i) => i !== index),
                            );
                            setAreaError("");
                          }}
                        >
                          <X size={16} />
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="coverage-area-empty">
                    Your service areas will appear here.
                  </p>
                )}
                {form.service_areas.length >= 30 && (
                  <small>You have added the maximum of 30 areas.</small>
                )}
              </fieldset>
            </section>
            <WorkSettingsFields
              value={form.workDetails.settings}
              legacy={{
                availability: form.workDetails.availability,
                crew_size: form.workDetails.crewSize,
                capacity: form.workDetails.capacity,
              }}
              onChange={updateSettings}
            />
          </>
        )}
      </fieldset>
      <FormError error={error} />
      <footer className="workspace-save-bar">
        <span role="status">
          {busy ? (
            "Saving your changes…"
          ) : dirty ? (
            "You have unsaved changes"
          ) : success ? (
            <>
              <Check size={18} />
              Changes saved
            </>
          ) : (
            "Your saved information is shown above"
          )}
        </span>
        <button
          className="button primary"
          disabled={(!dirty && !canConfirmAvailability) || busy}
          type="submit"
        >
          {busy
            ? "Saving…"
            : canConfirmAvailability
              ? "Confirm availability"
              : "Save changes"}
        </button>
      </footer>
    </form>
  );
}

const emptySettings: WorkSettings = {
  availability: "",
  availableFrom: null,
  crewCount: null,
  peoplePerCrew: null,
  capacityQuantity: null,
  capacityUnit: "projects",
  capacityPeriod: "month",
};
function WorkSettingsFields({
  value,
  legacy,
  onChange,
}: {
  value?: WorkSettings;
  legacy: Pick<Work, "availability" | "crew_size" | "capacity">;
  onChange: (v: WorkSettings) => void;
}) {
  const v = value || emptySettings;
  const set = (changes: Partial<WorkSettings>) =>
    onChange({ ...v, ...changes });
  const wholeUnits = ["projects", "systems"].includes(v.capacityUnit);
  const hasTeam = !!(
    v.crewCount ||
    v.peoplePerCrew ||
    v.capacityQuantity ||
    legacy.crew_size ||
    legacy.capacity
  );
  const [teamOpen, setTeamOpen] = useState(hasTeam);
  return (
    <>
      <section
        className="coverage-section"
        aria-labelledby="coverage-availability-heading"
      >
        <header className="coverage-section-heading">
          <CalendarDays size={21} aria-hidden="true" />
          <div>
            <h3 id="coverage-availability-heading">When you can start</h3>
            <p>Help companies know whether to contact you about new work.</p>
          </div>
        </header>
        {!v.availability && legacy.availability && (
          <p className="coverage-existing">
            <span>Currently shown</span>
            {legacy.availability}
          </p>
        )}
        <div className="workspace-field-pair">
          <label>
            Are you taking new work?
            <select
              value={v.availability}
              onChange={(e) =>
                set({
                  availability: e.target.value as WorkSettings["availability"],
                  availableFrom:
                    e.target.value === "from_date" ? v.availableFrom : null,
                })
              }
            >
              <option value="">
                {legacy.availability && !v.availability
                  ? "Keep current availability"
                  : "Not specified"}
              </option>
              <option value="accepting">Yes, accepting new work</option>
              <option value="from_date">Yes, from a specific date</option>
              <option value="limited">Yes, but availability is limited</option>
              <option value="unavailable">No, not taking new work</option>
            </select>
          </label>
          {v.availability === "from_date" && (
            <label>
              Earliest start date
              <input
                type="date"
                required
                value={v.availableFrom || ""}
                onInvalid={(e) =>
                  e.currentTarget.setCustomValidity(
                    "Choose the date you can start.",
                  )
                }
                onChange={(e) => {
                  e.currentTarget.setCustomValidity("");
                  set({ availableFrom: e.target.value || null });
                }}
              />
            </label>
          )}
        </div>
        {v.availability === "limited" && (
          <p className="coverage-status-help">
            Companies can ask whether their job fits your schedule.
          </p>
        )}
        {v.availability === "unavailable" && (
          <p className="coverage-status-help">
            Your profile stays visible. Companies will see that you’re not
            taking new work.
          </p>
        )}
        {v.availability && (
          <p className="coverage-confirmation">
            <Check size={16} aria-hidden="true" />
            Saving this page confirms your availability for the next 30 days.
          </p>
        )}
      </section>
      <details
        className="coverage-optional"
        open={teamOpen}
        onToggle={(event) => setTeamOpen(event.currentTarget.open)}
      >
        <summary>
          <Users size={21} aria-hidden="true" />
          <span>
            <strong>Your crews & workload</strong>
            <small>
              Optional · Add these details if you provide on-site services.
            </small>
          </span>
          <ChevronDown size={19} aria-hidden="true" />
        </summary>
        <div className="coverage-optional-content">
          {!v.crewCount && !v.peoplePerCrew && legacy.crew_size && (
            <p className="coverage-existing">
              <span>Current crew information</span>
              {legacy.crew_size}
              <small>Add numbers below to update this information.</small>
            </p>
          )}
          <div className="workspace-field-pair">
            <label>
              Number of crews
              <input
                type="number"
                inputMode="numeric"
                min="1"
                max="10000"
                step="1"
                placeholder="e.g. 3"
                value={v.crewCount ?? ""}
                onChange={(e) =>
                  set({
                    crewCount: e.target.value ? Number(e.target.value) : null,
                  })
                }
              />
            </label>
            <label>
              People in each crew
              <input
                type="number"
                inputMode="numeric"
                min="1"
                max="1000"
                step="1"
                placeholder="e.g. 5"
                value={v.peoplePerCrew ?? ""}
                onChange={(e) =>
                  set({
                    peoplePerCrew: e.target.value
                      ? Number(e.target.value)
                      : null,
                  })
                }
              />
            </label>
          </div>
          <fieldset className="coverage-capacity">
            <legend>How much work can you take on?</legend>
            <p>
              An approximate amount helps companies understand the size of jobs
              you handle.
            </p>
            {!v.capacityQuantity && legacy.capacity && (
              <p className="coverage-existing">
                <span>Currently shown</span>
                {legacy.capacity}
                <small>Add an amount below to update this information.</small>
              </p>
            )}
            <div className="coverage-capacity-fields">
              <label>
                Up to
                <input
                  type="number"
                  inputMode={wholeUnits ? "numeric" : "decimal"}
                  min={wholeUnits ? "1" : "0.01"}
                  max="100000000"
                  step={wholeUnits ? "1" : "0.01"}
                  placeholder="e.g. 5"
                  value={v.capacityQuantity ?? ""}
                  onChange={(e) => {
                    set({
                      capacityQuantity: e.target.value
                        ? Number(e.target.value)
                        : null,
                    });
                  }}
                />
              </label>
              <label>
                Measured in
                <select
                  value={v.capacityUnit}
                  onChange={(e) =>
                    set({
                      capacityUnit: e.target
                        .value as WorkSettings["capacityUnit"],
                    })
                  }
                >
                  <option value="projects">Projects</option>
                  <option value="systems">Systems</option>
                  <option value="kW">kW</option>
                  <option value="MW">MW</option>
                </select>
              </label>
              <label>
                Per
                <select
                  value={v.capacityPeriod}
                  onChange={(e) =>
                    set({
                      capacityPeriod: e.target
                        .value as WorkSettings["capacityPeriod"],
                    })
                  }
                >
                  <option value="week">Week</option>
                  <option value="month">Month</option>
                </select>
              </label>
            </div>
          </fieldset>
        </div>
      </details>
    </>
  );
}
