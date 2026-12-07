# Company onboarding and invitations

One person has one sign-in and may belong to several companies. Individual browsing does not prevent that person from joining a team later. Membership, not an email domain or a public profile, grants company access.

| Entry | What the person sees | Result |
| --- | --- | --- |
| Email invitation, new account | “Alex invited you to join Example on Colabb.” Password field and Create password and join | The private, expiring email link verifies the invited address, creates the account and adds the invited role atomically. |
| Email invitation, existing account | Sign in, then Join Example | Existing credentials are preserved. The signed-in address must match the invitation. |
| Ordinary sign-up | Verify email, then suggested companies and a company search | Work-domain matches against sourced domains or company websites are suggested; personal email providers are excluded from domain suggestions. |
| Managed company | Request to join | Owner/admin receives an email and an in-app notification. Requester sees Pending and can continue browsing or cancel. |
| Unclaimed company | Claim company | Existing domain-evidence or manual-review claim process applies. A join request cannot create an owner. |
| New business | Create company | Required name, business type, location and explicit authority confirmation; duplicate company checks remain. |
| Individual | Continue on my own | Explore immediately after email verification. Find or join a company remains available in the account menu. |
| Returning user without a company | Find or join a company in the account menu and company-only empty states | No need to create a duplicate account or business. |

Owners and administrators review requests in Company settings → Team. Approval creates member access only; only an owner can subsequently grant administrator privileges. Approval and decline send an email and an in-app update. Approval does not silently switch a person's active company; the person opens their new team from the confirmation or account menu.

Invitation emails use the existing encrypted mail outbox, plaintext plus HTML, a three-day expiry, and delivery retries. The Team page reports queued, sent or failed delivery. Resending creates a new secret link and revokes the previous one. Revoked, accepted or expired invitations cannot be delivered by a queued email. Old company welcome URLs still work for signed-in recipients with a valid invitation.

No existing invitations are bulk resent. Domain matching (including a company website hosted on a subdomain of the work email domain) never automatically grants membership. Unverified emails, revoked/expired tokens, wrong accounts, non-admin reviews, repeated requests and cross-company actions are covered by regression checks.

Validation: build the API and Colabb, migrate an isolated database ending in `_test`, then run `TEST_DATABASE_URL=... node tests/run-team-onboarding.mjs --browser`. The mail test uses a local capture server and never sends mail externally. The standard `tests/run.mjs` also includes the new onboarding API suite.
