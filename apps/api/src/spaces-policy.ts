export const SPACE_MAX_PARTICIPANTS = 50;
export const SPACE_MAX_SPEAKERS = 8;
export const SPACE_TOKEN_TTL_SECONDS = 60;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function pilotCompanyIds(env: NodeJS.ProcessEnv = process.env) {
  if (env.SPACES_ENABLED !== "true") return [];
  return [
    ...new Set(
      (env.SPACES_PILOT_COMPANY_IDS || "")
        .split(",")
        .map((s) => s.trim())
        .filter((s) => uuid.test(s)),
    ),
  ];
}
export function spaceCanManage(
  space: { created_by: string },
  person: { userId: string },
  participant?: { role: string; banned_at?: unknown; left_at?: unknown },
) {
  return (
    space.created_by === person.userId ||
    (!!participant &&
      participant.role === "cohost" &&
      !participant.banned_at &&
      !participant.left_at)
  );
}
export function spaceCanPublish(role: string) {
  return ["host", "cohost", "speaker"].includes(role);
}
export function safeSpacePin(path: string) {
  // A pin is an existing Colabb resource, not an arbitrary redirect or URL.
  return /^\/(?:[a-z0-9-]+\/(?:posts|projects)\/[0-9a-f-]{36}|network\/(?:posts|rfps)\/[0-9a-f-]{36}|jobs\/[0-9a-f-]{36}|companies\/[a-z0-9-]+)$/.test(
    path,
  );
}
