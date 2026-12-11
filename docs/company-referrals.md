# Get Verified

Company referrals invite a separate business into Colabb. They never add a recipient to the inviting company's team. Existing team invitations remain at `/settings/team` and `/invite/:token`.

## Invitation and attribution

- **Get Verified** at `/invite-to-colabb` is a shared company dashboard. Every verified teammate can invite a new contact by first name and email. Existing Colabb accounts cannot be invited, reminded, or newly attributed to a referral. Invitations identify both the person and the company, for example “Hasnain Kazmee from Sunhub invited you to Colabb.”
- Each teammate can copy or share a reusable `/join-colabb/:username/:code` link. It credits that teammate's contribution to the company's collective goal. Links stop working when their sender leaves the company or the company is archived. Username changes retain the link's attribution and redirect to the current username.
- Addressed email invitations use a separate, hashed, 30-day capability at `/welcome/:token`. Accepting this private email link verifies the addressed mailbox. Public share links use the ordinary registration and email verification flow; they do not verify a mailbox or grant any membership.
- The first accepted referral wins. The dashboard shows invitation delivery, acceptance, completed companies and the teammate responsible. Completed companies link to their public profiles. An accepted referral has 90 days to finish onboarding.
- Invitation mail uses the configured SMTP sender address, with the inviting person's name and company in its display name. The address is not replaced with an unverified domain. Outbox payloads are encrypted and cleared after delivery, cancellation or expiry. Delivery retries and failed delivery status use the existing mail worker.
- Limits: 50 new invitations per company/day, 10 per sender/hour, up to 3 inviting companies per recipient/30 days; resend after 24 hours, maximum 3 sends per invitation. Declining suppresses subsequent referral invitation emails. Explicitly joining through a public link does not remove email suppression.

## Company-first signup

The work email field suggests companies from exact sourced-domain or normalized website-host matches. Only active, non-demo directory profiles appear; personal email providers and the inviting company are excluded. The sender confirms a company with a dropdown or chooses “No / I’m not sure.” No match or a failed lookup leaves ordinary invitations available. Changing the email clears confirmation and cancels stale lookups.

A confirmed company is saved as a suggestion, shown in invitation tracking, and offered to the recipient before company search. The recipient can choose another company. Sending revalidates the domain match; archived or deleted companies disappear from previews. Suggestions never create claim-domain evidence, memberships or referral credit.

Both email and shared links open a company search first. An unclaimed profile offers **Claim**; a managed profile offers **Request to join**; a missing company offers **Create**. Selecting a company is followed by account creation and automatic sign-in. Company selection and referral attribution are committed with account creation, so a failed or duplicate selection does not leave an extra account or company. Selection survives refresh and sign-in.

An addressed email invitation already proves access to that mailbox. A public sharing link requires the ordinary six-digit email check. A sourced matching work domain can claim an existing listing automatically; other claims require review. Existing managed teams still require an administrator’s approval. The user goes directly to the selected company’s profile editor once authorized. Refreshing or repeating the final step cannot create another company or claim.

The single-line **Get verified** entry appears above communities in the feed sidebar and above the feed on mobile, without explanatory subtext. A restrained three-cycle icon pulse and sheen draw attention; both stop for reduced-motion preferences. Account and profile menus use the same blue-tick entry.

## Completed company

A conversion requires a verified user who completed onboarding and owns or administers a separate, newly managed company. Claiming an existing unclaimed directory profile is eligible. The company needs a website, company type, overview, services, service area and location. A verified work email must match the website domain, or the company must have an approved ownership claim. Personal email domains are not business ownership proof.

Self referrals, existing managed companies, duplicate businesses/domains, and companies sharing members with the referring company do not count. The conversion worker checks pending referrals every 30 seconds and runs immediately after onboarding and profile changes. Unique constraints and serialized conversion transactions prevent duplicate credit or repeated milestone awards.

## Earned benefits

| Completed companies | Recognition | Implemented benefit |
| --- | --- | --- |
| 3 | Permanent blue **Community verified** tick | 30 days of extra priority in relevant company recommendations. |
| 10 | Permanent metallic **Platinum Company** tick | 90 days of recommendation priority with twice the blue tier's ranking increment; directory priority among equally complete profiles; a permanent 30-day performance report. |

Badges appear on company profiles, directory cards, recommended companies and company post authors. Their accessible descriptions explain that they recognize completed referrals rather than verifying trade licenses or certifications.

Recommendation boosts are 0.04/0.08 and only apply above the existing content-relevance threshold. Existing location grouping, blocks, follows and exposure limits remain in effect. Directory priority is a tie-break after current directory pins, managed status and profile completeness; it does not bypass filters or completeness. Both ranking benefits read active award dates. Award dates never restart when the dashboard loads or a company earns more referrals. The badge and Platinum report remain after visibility expires. There is no promise of a fixed impression count or guaranteed work.

The report counts visible recommendation-card events, distinct people viewing those cards, and current company/individual followers who followed in the last 30 days. Followers are measured across Colabb; the report does not claim they were all caused by the referral boost.

## Operations and validation

Migrations `060_company_referrals.sql`, `061_referral_sharing.sql`, `062_referral_company_selection.sql`, and `063_referral_company_suggestions.sql` are additive. Deployment must run migrations before starting the new API and jobs service. Rollback may leave these additive records intact.

Tests: `tests/company-referrals.test.mjs`, `tests/referral-eligibility.test.mjs`, `tests/referral-signup.test.mjs`, `tests/team-mail.test.mjs`, `tests/browser/colabb-referrals.spec.ts`, and the jobs-service recommendation unit tests. They cover 3/10 milestones, company-first signup and resume, share-link verification, existing-member exclusions, company/team separation, claims, duplicates, concurrent reconciliation, SMTP cancellation, phone/desktop rendering, reduced motion, analytics access, and directory priority/expiry.

`tests/referral-company-suggestions.test.mjs` additionally checks lookup authorization, domain evidence, personal-email exclusions, stale or unrelated company rejection, persistence, recipient choice, and ownership protections. Browser tests cover confirmation, changing email, skipping a match, and recipient suggestions at desktop and phone sizes.
