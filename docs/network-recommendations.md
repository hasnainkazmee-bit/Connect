# Company discovery in Network

Recommendations use a content-based model, computed inside the jobs service. The
corpus is the public company directory, including unclaimed profiles. No company
or private project information is sent to an external service.

## Ranking

The model learns inverse document frequencies from services, reviewed offerings
and bounded profile descriptions. Solar vocabulary is normalized (panels/modules,
batteries/BESS, installers/installation). Sublinear term frequencies and L2
normalization produce vectors compared with cosine similarity.

Ranking combines the active company's profile, complementary business roles,
its own open jobs and RFPs, and the average vector of companies the user follows.
It also learns a weighted average of public profiles of companies with which the
active company has had meaningful business interactions. Answered job/RFP
invitations have weight 2, two-way company or job conversations weight 3, and
awarded jobs or selected RFP proposals weight 4. Unanswered invitations, one-sided
messages, draft/withdrawn proposals, cancelled jobs and disconnected conversations
do not teach preferences. Signals expire after 180 days and decay with a 90-day
half-life. Only the strongest decayed outcome per partner contributes; sending more
messages cannot increase that partner's weight or refresh an old unanswered reply.
Sparse histories are discounted by `total weight / (total weight + 4)`.

The score weights are 0.26 profile similarity, 0.28 complementary role, 0.44 open
project relevance, 0.18 follows and 0.34 confidence-adjusted business affinity.
These are weighted ranking scores, not probabilities or a trained prediction of
successful work. No message bodies, proposal content or other companies' private
activity enter the learned vectors. Business outcomes are shared within the active
company; follows and dismissals remain personal within that company context.
Declared service coverage contributes more than a shared headquarters location.
Profile completeness provides a small quality boost; a diminishing-return penalty
for repeated business types diversifies the result. Popularity is not a ranking
signal. Empty profiles fall back to directory quality rather than invented needs.

Public vectors are cached for two minutes and rebuilt when directory membership
changes. Follows, blocks, archives, dismissals and private project context are read
fresh, as are business outcomes. Blocked, archived, dismissed and other-demo
partners cannot influence either learned profile, even during the vector cache's
lifetime. Outcome queries use indexed metadata and cap quote/proposal histories
at 240 per side, recent job messages at 480 and distinct contributing partners at
120. These signals are scoped to the authenticated user and active company.
Individual users without a company have a separate personal follow scope.

Company profile headers expose public follower and following totals. A company
counts once even if several current teammates follow the same profile. Personal
followers count separately. Following totals include the distinct companies that
current teammates follow while acting as that company. Archived companies,
cross-demo follows, removed memberships and blocked company relationships do not
contribute. Totals refresh after a successful profile follow or unfollow.

The explanation on each card comes from actual profile fields. Headquarters alone
can produce "based in Ohio", never "serves Ohio". Structured coverage is used only
while its supporting research remains current. These are discovery suggestions,
not statements of availability, certification, or job eligibility.

## Feed placement

The first insertion follows 4–5 posts for an early network, or 6–8 for someone
already following several companies. A stable user/company/day seed varies the
position without reshuffling a page while it is being read. A shorter feed puts
the module at its end; an empty feed offers it as a useful starting point. It does
not appear in saved posts, community discussions, or a company's own post tab.
Short feeds avoid adjacent job/RFP and company suggestion modules.

Each module contains up to eight companies in a coherent group, with five to
eight preferred when enough relevant candidates exist. Headings name the actual
group, for example "Battery storage suppliers serving Ohio" or "Solar installers".
The active company's business type, services, project context and learned affinity
determine each group's relevance. On later visits, the last actually viewed
business family yields to an alternative with at least 65% of the best group's
merit. Seven days of category exposures further favor less-seen relevant groups,
with a seven-day half-life. Battery, module, inverter and general equipment
suppliers count as one family. A refresh without an exposure does not force a
rotation; the mounted carousel never changes category. When no comparable
alternative exists, relevance takes priority over variety. A location appears only when every candidate has declared
coverage there. Sparse groups are not padded with unrelated companies. Where
possible, the first three sidebar suggestions are excluded from the carousel.

Phones show one card and a peek of the next, with native horizontal swiping and
scroll snap. Desktop shows two cards with previous/next arrows, trackpad scrolling
and keyboard arrows. The card count tracks the visible range. Following every
visible card advances to the next unfollowed suggestion after a brief confirmation:
two cards on desktop, one on phones. A failed follow, returning to completed cards,
or resizing does not advance it. New interaction cancels the pending movement;
reduced-motion preferences are respected. Dismissed cards are removed.
The module contains only its specific heading, logos, company names, one short
relevance line, Follow buttons and navigation. There is no introductory paragraph
or promotional footer.

Only one module is allowed per Network page visit. An impression is recorded when
at least half the module is visible in an active tab for 1.2 seconds. Server-side
history enforces a 30-minute cooldown and a rolling maximum of three modules per
24 hours, shared across tabs/devices. A separate card-view event requires 65% of
that card to be visible for 1.2 seconds in the active tab. Offscreen carousel cards
are not counted. Companies actually seen are excluded from feed recommendations
for seven days. Following pauses new modules for four hours;
a dismissal or "show fewer" pauses them for a day; repeated dismissals pause them
for a week. A dismissed company stays out of both recommendation surfaces for
90 days. Direct company search and following remain available.

Followed cards retain their Following state and remain available by sliding back. In
the sidebar, it disappears and the next suggestion fills the third slot without
reordering the two survivors. A sidebar follow also suppresses a module that has
not been seen yet. Feedback failures never interrupt reading.

## Infinite feed

Network requests 20 posts at a time using the existing descending sequence cursor.
An observer on the active scrolling surface preloads the next page within 600px
of the end. A single in-flight request prevents duplicate loads; IDs are deduplicated
on append. Tab, actor and feed changes abort obsolete requests and discard stale
responses. Errors retain already-loaded posts and require a deliberate retry,
rather than continuously retrying in the background. The final page shows a quiet
end state. Additional pages do not insert extra recommendation modules or reshuffle
the visible one. Images retain their existing lazy loading and video visibility rules.

## Follow identity

A follow targets the existing company ID, independently of listing ownership.
The claim workflow changes that same row from unclaimed to managed, so followers
remain and future posts enter their Following feeds. Unclaimed company links
include directory context, and their profile pages distinguish public listings
from active Colabb teams. Existing company
members' follows remain personal to their active company, rather than shared team
preferences. Archived, blocked, self, and other-demo-realm targets are excluded.

## Validation

Rust unit tests cover vocabulary, cosine similarity, confidence weighting, category
rotation, sparse groups and truthful location reasons.
Network API tests exercise relevance ordering, own-project context, unclaimed
follows, claim retention, access boundaries, individual follows, exposure
idempotency, rolling caps, persistent dismissal, reciprocal conversation outcomes,
answered job/RFP invitations, selected proposals, awards, decay, company/individual
isolation and exposure-driven rotation. Browser tests cover insertion,
visible impressions, per-card exposure, desktop sliding, phone swiping, stable
follow/refill, dismissal, refresh cooldown, pagination, retry, stale-response
cancellation and phone width. The release gate requires the recommendation event
table, category column and learning migration before switching services.
