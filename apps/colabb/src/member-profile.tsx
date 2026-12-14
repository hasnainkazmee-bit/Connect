import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import {
  ArrowLeft,
  ArrowUpRight,
  AtSign,
  Camera,
  Eye,
  Globe,
  Linkedin,
  LoaderCircle,
  LockKeyhole,
  UserRound,
} from "lucide-react";
import { api } from "./api";
import { useApp } from "./context";
import { Avatar } from "./identity";
import { FormError, useUnsavedChanges } from "./management";
import {
  previewMemberProfile,
  type EditableMemberProfile,
  type PublicMemberProfile,
} from "../../api/src/shared/member-profile";
import { useInfinitePosts } from "./network/infinite-posts";
import { networkTime } from "./network/client";
import "./brand/member-profile.css";

function Visibility({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className={`member-visibility ${checked ? "is-public" : ""}`}>
      <input
        type="checkbox"
        aria-label={`Show ${label} publicly`}
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      {checked ? <Globe size={13} /> : <LockKeyhole size={13} />}
      <span>{checked ? "Public" : "Only me"}</span>
    </label>
  );
}

function ProfileCard({ profile }: { profile: PublicMemberProfile }) {
  return (
    <article className="member-public-card">
      <div className="member-public-header">
        <Avatar
          name={profile.name}
          imageUrl={profile.avatar_url}
          className="member-avatar-large"
        />
        <h1>{profile.name}</h1>
        {profile.username && <span className="member-handle">@{profile.username}</span>}
        {profile.companies.length > 0 && (
          <div className="member-affiliations">
            {profile.companies.map((c) => (
              <div key={c.company_id}>
                {c.title && <span>{c.title} at </span>}
                <Link to={`/${c.username || c.slug}`}>
                  {c.name}
                  <ArrowUpRight size={14} />
                </Link>
              </div>
            ))}
          </div>
        )}
      </div>
      {profile.bio && (
        <section>
          <h2>About</h2>
          <p className="member-bio">{profile.bio}</p>
        </section>
      )}
      {profile.linkedin_url && (
        <a
          className="member-linkedin"
          href={profile.linkedin_url}
          target="_blank"
          rel="noopener noreferrer nofollow"
        >
          <Linkedin size={17} /> Connect on LinkedIn <ArrowUpRight size={16} />
        </a>
      )}
    </article>
  );
}

export function MemberProfileEditor() {
  const { session, setSession, refresh, toast } = useApp();
  const [profile, setProfile] = useState<EditableMemberProfile | null>(null);
  const [saved, setSaved] = useState("");
  const nextChange = profile?.username_change_available_at;
  const [unlockedAt, setUnlockedAt] = useState(0);
  useEffect(() => {
    if (!nextChange) return;
    let timer: number;
    const check = () => {
      const remaining = Date.parse(nextChange) - Date.now();
      if (remaining > 0) timer = window.setTimeout(check, Math.min(remaining, 86400000));
      else setUnlockedAt(Date.parse(nextChange));
    };
    check();
    return () => window.clearTimeout(timer);
  }, [nextChange]);
  const [file, setFile] = useState<File | null>(null),
    [photoAction, setPhotoAction] = useState<"keep" | "replace" | "remove">(
      "keep",
    );
  const [localPhoto, setLocalPhoto] = useState("");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const picker = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let cancelled = false;
    api<{ profile: EditableMemberProfile }>("/account/profile")
      .then((r) => {
        if (!cancelled) {
          setProfile(r.profile);
          setSaved(JSON.stringify(r.profile));
        }
      })
      .catch((e) => {
        if (!cancelled) setError(e.message);
      });
    return () => {
      cancelled = true;
    };
  }, [session.user?.id]);
  useEffect(() => {
    if (!file) {
      setLocalPhoto("");
      return;
    }
    const url = URL.createObjectURL(file);
    setLocalPhoto(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const dirty =
    !!profile && (JSON.stringify(profile) !== saved || photoAction !== "keep");
  useUnsavedChanges(dirty, busy);
  function change<K extends keyof EditableMemberProfile>(
    key: K,
    value: EditableMemberProfile[K],
  ) {
    setProfile((p) => (p ? { ...p, [key]: value } : p));
  }
  function choosePhoto(value?: File) {
    if (!value) return;
    if (value.size > 10 * 1024 * 1024) {
      setError("Choose a photo smaller than 10 MB.");
      return;
    }
    if (!["image/jpeg", "image/png", "image/webp"].includes(value.type)) {
      setError("Use a JPG, PNG, or WebP photo.");
      return;
    }
    setError("");
    setFile(value);
    setPhotoAction("replace");
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!profile || busy) return;
    setBusy(true);
    setError("");
    try {
      const body = new FormData();
      body.set(
        "profile",
        JSON.stringify({
          username: profile.username,
          bio: profile.bio,
          linkedin_url: profile.linkedin_url,
          profile_public: profile.profile_public,
          photo_public: profile.photo_public,
          bio_public: profile.bio_public,
          linkedin_public: profile.linkedin_public,
          companies: profile.companies.map(
            ({ company_id, title, profile_public }) => ({
              company_id,
              title,
              profile_public,
            }),
          ),
          version: profile.version,
          photo_action: photoAction,
        }),
      );
      if (file && photoAction === "replace") body.set("file", file);
      const result = await api<{ profile: EditableMemberProfile }>(
        "/account/profile",
        { method: "PUT", body },
      );
      setProfile(result.profile);
      setSaved(JSON.stringify(result.profile));
      setFile(null);
      setPhotoAction("keep");
      setSession({
        ...session,
        user: session.user
          ? { ...session.user, username: result.profile.username, avatar_url: result.profile.photo_url }
          : null,
        companies: session.companies.map((c) => ({
          ...c,
          title:
            result.profile.companies.find((m) => m.company_id === c.id)
              ?.title ?? c.title,
        })),
      });
      refresh();
      toast("Profile and privacy settings saved.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (!profile)
    return (
      <div className="member-profile-page">
        <FormError error={error} />
        {!error && (
          <p className="member-loading">
            <LoaderCircle className="spin" size={18} /> Loading your profile…
          </p>
        )}
      </div>
    );
  const locked = !!nextChange && Date.parse(nextChange) > unlockedAt;
  const photo =
    photoAction === "remove" ? null : localPhoto || profile.photo_url;
  const preview = previewMemberProfile({ ...profile, photo_url: photo });
  return (
    <div className="member-profile-page">
      <div className="member-page-heading">
        <div>
          <span className="member-eyebrow">YOUR ACCOUNT</span>
          <h1>Your profile</h1>
          <p>Introduce yourself. Choose what you share.</p>
        </div>
        <Link to="/account" className="member-settings-link">
          Account & security <ArrowUpRight size={16} />
        </Link>
      </div>
      <div className="member-editor-layout">
        <form className="member-editor" onSubmit={save}>
          <fieldset disabled={busy}>
            <div className="member-profile-visibility">
              <div>
                <strong>Profile visibility</strong>
                <p>
                  Only me hides your profile and personal posts from others. Your name stays on company posts and comments.
                </p>
              </div>
              <label className="member-visibility">
                <input
                  type="checkbox"
                  aria-label="Make my profile public"
                  checked={profile.profile_public}
                  onChange={(e) => change("profile_public", e.target.checked)}
                />
                {profile.profile_public ? <Globe size={13} /> : <LockKeyhole size={13} />}
                <span>{profile.profile_public ? "Public" : "Only me"}</span>
              </label>
            </div>
            <p className="member-privacy-note">
              Your name stays on posts and comments you publish. Your email and
              account permissions are never part of your public profile. Company
              teammates can still see your work role in team settings.
            </p>
            <div className="member-editor-section">
              <div className="member-field-heading">
                <h2>Profile photo</h2>
                <Visibility
                  label="profile photo"
                  checked={profile.photo_public}
                  onChange={(v) => change("photo_public", v)}
                />
              </div>
              <div className="member-photo-edit">
                <Avatar
                  name={profile.name}
                  imageUrl={photo}
                  className="member-avatar-large"
                />
                <div>
                  <strong>{profile.name}</strong>
                  <div className="member-photo-actions">
                    <button
                      type="button"
                      className="button"
                      onClick={() => picker.current?.click()}
                    >
                      <Camera size={15} />
                      {photo ? "Change photo" : "Upload photo"}
                    </button>
                    {photo && (
                      <button
                        type="button"
                        className="member-text-button"
                        onClick={() => {
                          setFile(null);
                          setPhotoAction("remove");
                        }}
                      >
                        Remove
                      </button>
                    )}
                  </div>
                  <small>JPG, PNG or WebP · Up to 10 MB</small>
                </div>
                <input
                  ref={picker}
                  type="file"
                  aria-label="Profile photo"
                  accept="image/jpeg,image/png,image/webp"
                  hidden
                  onChange={(e) => {
                    choosePhoto(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
              </div>
            </div>
            <div className="member-editor-section">
              <div className="member-field-heading"><label htmlFor="member-username">Username</label></div>
              <div className="member-url-input">
                <AtSign size={17} aria-hidden="true" />
                <input id="member-username" type="text" autoCapitalize="none" autoComplete="off" spellCheck={false}
                  required minLength={3} maxLength={30} pattern="[a-z][a-z0-9_]{2,29}"
                  title="Start with a letter. Use 3–30 letters, numbers or underscores."
                  aria-describedby="member-username-hint" readOnly={locked} value={profile.username}
                  onChange={e => change("username", e.target.value.toLowerCase().replace(/^@/, ""))} />
              </div>
              <small id="member-username-hint" aria-live="polite">
                {locked ? <>You can change your username again on <time dateTime={nextChange}>
                  {new Date(nextChange).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
                </time>.</> : "You can change your username once every 30 days."}
              </small>
            </div>
            <div className="member-editor-section">
              <div className="member-field-heading">
                <label htmlFor="member-bio">Bio</label>
                <Visibility
                  label="bio"
                  checked={profile.bio_public}
                  onChange={(v) => change("bio_public", v)}
                />
              </div>
              <textarea
                id="member-bio"
                rows={4}
                maxLength={1500}
                placeholder="What do you work on? Tell people a little about your experience."
                value={profile.bio}
                onChange={(e) => change("bio", e.target.value)}
              />
              <small className="member-character-count">
                {profile.bio.length.toLocaleString()} / 1,500
              </small>
            </div>
            <div className="member-editor-section">
              <div className="member-field-heading">
                <label htmlFor="member-linkedin">LinkedIn</label>
                <Visibility
                  label="LinkedIn"
                  checked={profile.linkedin_public}
                  onChange={(v) => change("linkedin_public", v)}
                />
              </div>
              <div className="member-url-input">
                <Linkedin size={18} />
                <input
                  id="member-linkedin"
                  type="text"
                  inputMode="url"
                  autoComplete="url"
                  maxLength={300}
                  placeholder="linkedin.com/in/your-name"
                  value={profile.linkedin_url}
                  onChange={(e) => change("linkedin_url", e.target.value)}
                />
              </div>
            </div>
            <div className="member-editor-section">
              <h2>Company & role</h2>
              <p className="member-section-help">
                Your job title describes your work. It does not change your
                company access.
              </p>
              {profile.companies.length ? (
                profile.companies.map((c) => (
                  <div key={c.company_id} className="member-company-edit">
                    <div className="member-field-heading">
                      <label htmlFor={`member-title-${c.company_id}`}>
                        {c.name}
                      </label>
                      <Visibility
                        label={`${c.name} and role`}
                        checked={c.profile_public}
                        onChange={(v) =>
                          change(
                            "companies",
                            profile.companies.map((m) =>
                              m.company_id === c.company_id
                                ? { ...m, profile_public: v }
                                : m,
                            ),
                          )
                        }
                      />
                    </div>
                    <input
                      id={`member-title-${c.company_id}`}
                      maxLength={120}
                      autoComplete="organization-title"
                      placeholder="Your role, e.g. Project manager"
                      value={c.title}
                      onChange={(e) =>
                        change(
                          "companies",
                          profile.companies.map((m) =>
                            m.company_id === c.company_id
                              ? { ...m, title: e.target.value }
                              : m,
                          ),
                        )
                      }
                    />
                  </div>
                ))
              ) : (
                <p className="member-section-help">
                  <Link to="/join-company">Find or join your company</Link> to
                  add your role.
                </p>
              )}
            </div>
          </fieldset>
          <div className="member-editor-footer">
            <FormError error={error} />
            <span>
              {dirty ? "You have unsaved changes." : "Your changes are saved."}
            </span>
            <button className="button primary" disabled={busy || !dirty}>
              {busy ? (
                <>
                  <LoaderCircle size={16} className="spin" /> Saving…
                </>
              ) : (
                "Save profile"
              )}
            </button>
          </div>
        </form>
        <aside className="member-preview" aria-label="Public preview">
          <div className="member-preview-heading">
            <Eye size={17} />
            <h2>Public preview</h2>
          </div>
          <p>This is what other people will see after you save.</p>
          {preview ? (
            <ProfileCard profile={preview} />
          ) : (
            <div className="member-private-preview">
              <LockKeyhole size={28} />
              <h3>Your profile is private</h3>
              <p>
                Turn on your public profile and choose which details to share.
              </p>
            </div>
          )}
          {profile.profile_public && !dirty && (
            <Link className="member-preview-link" to={`/people/${profile.username || profile.id}`}>
              View public profile <ArrowUpRight size={15} />
            </Link>
          )}
        </aside>
      </div>
    </div>
  );
}

function PersonalUpdates({ id }: { id: string }) {
  const {session} = useApp();
  const {posts, nextCursor, more, error, load, sentinel} = useInfinitePosts(
    "feed=professionals&limit=6&author_id=" + id, 0,
    `${session.user?.id || "guest"}:${session.activeCompanyId || "personal"}`,
  );
  if (!error && !posts.length) return null;
  return (
    <section className="member-updates" aria-label="Personal posts">
      <h2>Posts</h2>
      {posts.map(p => (
        <Link key={p.id} to={`/network/posts/${p.id}`}>
          <span>
            <time dateTime={p.created_at}>{networkTime(p.created_at)}</time>
            <strong>{p.body || (p.files[0]?.mime_type.startsWith("video/") ? "Video" : "Photo update")}</strong>
          </span>
          <ArrowUpRight aria-hidden="true" size={18} />
        </Link>
      ))}
      {!!nextCursor && <div ref={sentinel} />}
      {more && <p role="status">Loading posts…</p>}
      {error && <button type="button" onClick={() => load(!!nextCursor)}>Retry loading posts</button>}
    </section>
  );
}

export function MemberProfilePage() {
  const { id } = useParams(),
    { session } = useApp();
  const [profile, setProfile] = useState<PublicMemberProfile | null>(null),
    [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    setProfile(null);
    setError("");
    api<{ profile: PublicMemberProfile }>(`/people/${id}`)
      .then((r) => {
        if (!cancelled) setProfile(r.profile);
      })
      .catch((e) => {
        if (!cancelled) setError(e.message);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);
  return (
    <div className="member-profile-page member-profile-view">
      <div className="member-profile-nav">
        <Link to="/network">
          <ArrowLeft size={16} /> Back to feed
        </Link>
        {profile && session.user?.id === profile.id && (
          <Link to="/account/profile">
            <UserRound size={16} /> Edit your profile
          </Link>
        )}
      </div>
      {profile ? (
        <><ProfileCard profile={profile} /><PersonalUpdates id={profile.id} key={profile.id} /></>
      ) : error ? (
        <div className="member-private-preview">
          <LockKeyhole size={28} />
          <h1>Profile unavailable</h1>
          <p>{error}</p>
        </div>
      ) : (
        <p className="member-loading">
          <LoaderCircle className="spin" size={18} /> Loading profile…
        </p>
      )}
    </div>
  );
}
