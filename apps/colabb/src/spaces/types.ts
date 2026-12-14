export type SpacePerson = {
  id: string;
  name: string;
  avatar_url?: string;
  profile_url?: string;
  title?: string;
};
export type SpaceParticipant = {
  user_id: string;
  company_id: string;
  role: "host" | "cohost" | "speaker" | "listener";
  person: SpacePerson;
  company_name: string;
  hand_raised_at: string | null;
  invited_at: string | null;
  left_at: string | null;
  banned_at: string | null;
};
export type SpaceSummary = {
  id: string;
  title: string;
  status: "scheduled" | "live" | "ended" | "cancelled";
  starts_at: string;
  started_at: string | null;
  company_id: string;
  company_name: string;
  created_by: string;
  host_name: string;
  host: SpacePerson;
  speakers: SpacePerson[];
  participant_count: number;
  reminded: boolean;
};
export type SpaceDetail = SpaceSummary & {
  people: SpaceParticipant[];
  questions: {
    id: string;
    user_id: string;
    body: string;
    answered_at: string | null;
    created_at: string;
    person: SpacePerson;
    company_name: string;
  }[];
  me: SpaceParticipant | null;
  can_manage: boolean;
  is_host: boolean;
  pinned_title: string;
  pinned_path: string;
};
