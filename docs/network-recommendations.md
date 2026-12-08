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
Declared service coverage contributes more than a shared headquarters location.
Profile completeness provides a small quality boost; a diminishing-return penalty
for repeated business types diversifies the result. Popularity is not a ranking
signal. Empty profiles fall back to directory quality rather than invented needs.

Public vectors are cached for two minutes and rebuilt when directory membership
changes. Follows, blocks, archives, dismissals and private project context are read
fresh. These signals are scoped to the authenticated user and active company.
Individual users without a company have a separate personal follow scope.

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

Only one module is allowed per Network page visit. An impression is recorded when
at least half the module is visible in an active tab for 1.2 seconds. Server-side
history enforces a 30-minute cooldown and a rolling maximum of three modules per
24 hours, shared across tabs/devices. Companies seen in a module are excluded from
feed recommendations for seven days. Following pauses new modules for four hours;
a dismissal or "show fewer" pauses them for a day; repeated dismissals pause them
for a week. A dismissed company stays out of both recommendation surfaces for
90 days. Direct company search and following remain available.

Following a card keeps the visible feed card in place with a Following state. In
the sidebar, it disappears and the next suggestion fills the third slot without
reordering the two survivors. A sidebar follow also suppresses a module that has
not been seen yet. Feedback failures never interrupt reading.

## Follow identity

A follow targets the existing company ID, independently of listing ownership.
The claim workflow changes that same row from unclaimed to managed, so followers
remain and future posts enter their Following feeds. "Directory profile" identifies
unclaimed cards; they are not presented as active Colabb teams. Existing company
members' follows remain personal to their active company, rather than shared team
preferences. Archived, blocked, self, and other-demo-realm targets are excluded.

## Validation

Rust unit tests cover vocabulary, cosine similarity and truthful location reasons.
Network API tests exercise relevance ordering, own-project context, unclaimed
follows, claim retention, access boundaries, individual follows, exposure
idempotency, rolling caps and persistent dismissal. Browser tests cover insertion,
visible impressions, stable follow/refill, dismissal, refresh cooldown and phone
width. The release gate requires the recommendation event table before switching
services.
