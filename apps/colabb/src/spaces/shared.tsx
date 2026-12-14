import { useState } from "react";
import { MicOff } from "lucide-react";
import type { SpacePerson, SpaceParticipant } from "./types";

export function SpaceAvatar({
  person,
  speaking = false,
  small = false,
  muted = false,
}: {
  person: SpacePerson;
  speaking?: boolean;
  small?: boolean;
  muted?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  return (
    <span
      className={`sp-face${speaking ? " is-speaking" : ""}${small ? " is-small" : ""}`}
    >
      {person.avatar_url && !failed ? (
        <img src={person.avatar_url} alt="" onError={() => setFailed(true)} />
      ) : (
        <span>
          {person.name
            .split(" ")
            .map((s) => s[0])
            .slice(0, 2)
            .join("")
            .toUpperCase()}
        </span>
      )}
      {speaking && (
        <span className="sp-voice" aria-label="Speaking">
          <i />
          <i />
          <i />
        </span>
      )}
      {muted && !speaking && (
        <span className="sp-avatar-muted" title="Microphone off">
          <MicOff size={13} />
        </span>
      )}
    </span>
  );
}
export const when = (date: string) =>
  new Date(date).toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
export const hasSpeakerInvite = (person: SpaceParticipant | null) =>
  !!person?.invited_at &&
  Date.now() - new Date(person.invited_at).getTime() < 120000;
