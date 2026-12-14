export type MemberIdentity = {
  id: string;
  name: string;
  username?: string;
  profile_url?: string;
  avatar_url?: string;
  title?: string;
};
export type MemberCompany = {
  company_id: string;
  name: string;
  username: string | null;
  slug: string;
  logo_url: string;
  title: string;
};
export type PublicMemberProfile = MemberIdentity & {
  bio?: string;
  linkedin_url?: string;
  companies: MemberCompany[];
};
export type EditableMemberProfile = {
  id: string;
  name: string;
  username: string;
  username_change_available_at?: string | null;
  bio: string;
  linkedin_url: string;
  photo_url: string | null;
  profile_public: boolean;
  photo_public: boolean;
  bio_public: boolean;
  linkedin_public: boolean;
  version: number;
  companies: (MemberCompany & { profile_public: boolean })[];
};

// The editor's preview uses the same visibility choices as the public API.
export function previewMemberProfile(
  p: EditableMemberProfile,
): PublicMemberProfile | null {
  if (!p.profile_public) return null;
  return {
    id: p.id,
    name: p.name,
    username: p.username,
    profile_url: `/people/${p.username || p.id}`,
    ...(p.photo_public && p.photo_url ? { avatar_url: p.photo_url } : {}),
    ...(p.bio_public && p.bio ? { bio: p.bio } : {}),
    ...(p.linkedin_public && p.linkedin_url
      ? { linkedin_url: p.linkedin_url }
      : {}),
    companies: p.companies
      .filter((c) => c.profile_public)
      .map(({ profile_public: _, ...c }) => c),
  };
}
