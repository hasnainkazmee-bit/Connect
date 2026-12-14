# Colabb Spaces: restricted audio pilot

The pilot is available only to signed-in, verified members actively representing either of these existing managed companies:

- Sunhub: `a79660d7-9787-4ba1-b75f-fab0eb6891eb`
- Colabb: `f87567a2-df44-470c-92cc-7de3f4ca3188`

`SPACES_ENABLED=true` and an explicit `SPACES_PILOT_COMPANY_IDS` list are both required. Empty or invalid configuration denies access. Names, email domains, claimed companies and client flags never confer access. Owners/admins create Spaces; members can listen and request the mic. No guest or outside-company listening in this release. Existing private profile photo choices are respected.

## Experience

Spaces appears in the Network sidebar and mobile section navigation only for pilot members. Live cards appear in their feed. The directory offers immediate or scheduled conversations. Rooms include a speaker stage, request/invite/accept mic flow, questions, pinned Colabb resources, and host moderation. A persistent player carries the room across app navigation and makes mic state explicit. Feed videos pause while a Space is connected. The LiveKit browser SDK loads on joining, not on feed load.

The focused room and the companion beside the feed share the same controls and state. On phones the companion becomes a bottom sheet; minimizing returns to the persistent player without interrupting audio. The player remains available on task pages such as the post composer. Speakers have explicit microphone-off/live states, listeners can request or cancel a request, and invitations can be accepted or declined. Accepting never turns the microphone on. Output sound can be muted independently.

The host's End action is always visible in the room, companion and player. A focused confirmation separates **End for everyone** from **Leave only**. Ending is idempotent, clears invitations and hand raises, disconnects participants and displays an ended state. Leaving immediately stops the local connection while leaving the conversation available to others. Failed end requests keep the confirmation open with a retryable error; Escape or dismissal does not end a room. Scheduled rooms use a separate cancellation confirmation. A host must leave or end the current room before starting or joining another.

Hosts can invite speakers, mute, move to audience, name a consenting speaker co-host, remove participants, and end the room. A co-host can moderate listeners and speakers, but cannot remove the host, change another co-host, or end the room. Scheduling and in-app go-live reminders are included. No recording, transcription, camera, webinar screen share, or automated email invitations are enabled in the pilot.

## Deployment

An independent `colabb-spaces` Compose project runs LiveKit v1.14.0 on the existing Sunhub server. It shares only the existing private Colabb Docker network, uses a 2 CPU / 1 GiB limit, and has no database or media storage volume. Its signing keys stay in a protected server file and the application environment. Setup uses `infra/spaces/compose.yaml` and `livekit.example.yaml`.

- TCP 7881 and UDP 7882 carry encrypted WebRTC media directly to the server.
- LiveKit signaling/API 7880 is never published to the Internet. Host port 17880 binds to loopback only for operations.
- Browser signaling uses the existing HTTPS address at `/api/spaces-rtc/rtc` (or `/rtc/v1`). The Colabb application validates the signed token AND current company membership, session, room, and admission before proxying. It never proxies LiveKit administrative endpoints.
- `LIVEKIT_INTERNAL_URL=http://colabb-spaces:7880`. The pilot uses `LIVEKIT_PUBLIC_URL=https://connect.sunhubapp.com/api/spaces-rtc`, through the existing Sunhub edge that already passes WebSockets. Every application page, sign-in and room API stays on `colabb.sunhub.com`; no DNS or AWS/Nginx change is needed.
- Signaling validates the exact allowed browser origin, short-lived room token and live membership admission. Its HTTP validation permits only those exact origins and does not use cross-site session cookies. The CSP permits the configured signaling origin only if it is one of the configured app origins.
- `/api/spaces-rtc` remains a same-origin option when all upstream proxies support WebSocket upgrades. The public AWS/Nginx hop was observed dropping upgrades on December 12, 2026; do not switch back without an authenticated public audio check.
- Pilot limits: 4 simultaneous rooms, 50 participants/room, 8 on stage. These are product limits, not vendor capacity claims.

Direct media uses UDP and TCP fallback. Restricted networks that allow only TLS port 443 will need a separately provisioned TURN/TLS endpoint; do not claim universal connectivity until that path is deployed and tested.

## Access and reliability

Every API checks the server-side pilot and current membership. Join tokens expire after 60 seconds and initially prohibit publication and data messages; the backend grants microphone-only publishing after an authorized role transition. User acceptance and browser permission are separate from the host invitation. Self-hosted LiveKit does not immediately revoke existing JWTs: the private signaling gateway checks admission nonces and rejects banned/ended/old-session joins even before token expiration. A five-second reconciliation loop removes invalid existing connections and reapplies speaker permissions. A company switch or session expiration disconnects the client and is independently enforced by the server.

Database migration 064 adds rooms, participation, questions, reminder subscriptions and a moderation audit. It does not change existing company/job/community records. Row/advisory locks serialize starts and speaker promotions. Starting fails closed when audio is unavailable. Ending commits before room deletion; reconciliation retries failed deletes. Rooms automatically close after a departure grace period. Privacy-sensitive pages and APIs must remain noindex and outside public sitemap/SEO exports.

Rollback: set `SPACES_ENABLED=false`, recreate only the Colabb app, let reconciliation remove rooms, and stop the separate audio project. Migration is additive and can stay. Do not run an old edge installer or modify Market routes.

## Tests

Run `npm run build`, then `docker compose -f tests/fixtures/spaces-compose.yaml up -d --wait` and `node tools/check-spaces.mjs`. This starts an isolated database on 5439 and LiveKit on 7890 with test-only keys. The runner applies migrations, launches both application services, and checks authorization, revoked tokens, scheduling, moderation and real two-browser audio at desktop and mobile widths. It never reads production keys or data. Use `docker compose -f tests/fixtures/spaces-compose.yaml down -v` to discard only these test containers and their data. CI runs the same suite.

The browser suite also verifies reminders and cancellation, invitation decline/re-invite, independent sound controls, leave-only and rejoin, end confirmation dismissal and failure recovery, companion/task navigation, and that ending disconnects both browsers and prevents rejoining. Screenshots are saved under `.research/spaces-pilot/`.
