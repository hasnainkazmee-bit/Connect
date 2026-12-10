# Colabb search and answer-engine discovery

Canonical origin: `https://colabb.sunhub.com`. The network is the home experience; `/` permanently redirects to `/network`.

## December 10, 2026 baseline

Search Console's verified `sunhub.com` property covers this subdomain. URL Inspection reported `/network` as **unknown to Google**, with no referring sitemap or recorded crawl. Its live test reported **URL is available to Google / Page can be indexed**. The problem was discovery, not a verified site-wide Google access block. No Colabb sitemap was present in the property's submitted-sitemap list.

The baseline sitemap omitted individual posts, communities and RFPs. Post share images requested an unsupported 1200-pixel derivative; the supported width is 1080. Public image/video responses inherited API `noindex`, and client hydration could replace valid initial metadata with `noindex` after a failed refresh. The release addresses these gaps. Search Console submission and indexing results must be recorded separately after deployment; an accessible URL is not proof of indexing or ranking.

## Public URLs

- `/services`: service directory.
- `/services/solar-installation`: companies with a current solar-installation offering.
- `/services/solar-installation/ohio`: providers based in Ohio or with recorded Ohio coverage for that offering.
- `/services/roofing/georgia/atlanta`: providers based in Atlanta or with explicit Atlanta city coverage. State-wide and country-wide coverage are not expanded into every city.
- `/services/solar-installation/ohio/page/2` and `/providers/page/2`: independently canonical paginated results. No query-string SEO landing pages.
- `/<company-username>/projects/<project-uuid>`: the company’s existing public portfolio case study. Historical company usernames redirect to the current canonical. Substantive case studies enter the sitemap automatically; archived companies, demos and removed projects return 404. This route never reads private job workspaces.
- `/claim`: indexable company-claim introduction. `/claim/<company-username>`: public, shareable ownership-entry page with a company-specific title and logo preview, but `noindex,follow` and no sitemap entry. Robots permits crawling so the noindex directive and social preview are readable.
- `/<company-username>`: the canonical company profile. Historical usernames, UUID routes and `/jobs/companies/<slug>` permanently redirect to it.
- `/providers/types`: business-type directory, with clean installer, manufacturer, developer, distributor, EPC and contractor pages.
- `/providers/types/manufacturers/solar-panels`, `/batteries` and `/inverters` (the latter two under the same manufacturers prefix): products supported by researched product-line records.
- `/network/posts` and `/network/posts/page/2`: crawlable public discussion archives alongside the interactive feed.
- `/<company-username>/posts/<id>`: public post, media, author and comments. `/<company-username>/posts/<id>/comments/page/2` exposes further comments through ordinary links. Legacy `/network/posts/<id>` links and historical company usernames permanently redirect to the current canonical; query parameters are retained for navigation but omitted from canonicals. A different company's username returns 404.
- `/network/communities/<id>` and `/page/2`: public community discussions. Company post archives and the public RFP list also have clean pagination.
- `/network/rfps/<id>`: a public project brief, with scope and proposal deadline.
- `/jobs/<id>`: an open public company-to-company job brief. Expired, closed and invite-only jobs are excluded from search output.
- `/help/directory`: direct answers about comparing companies, sourced product details, claiming profiles, hiring and finding work.

Filter/search query combinations remain app utilities, are `noindex,follow`, and do not enter the sitemap. Campaign parameters do not create alternate canonical pages. Empty combinations and unknown help/service pages return HTTP 404. Page 1 aliases redirect to the base URL.

## Eligibility and truthfulness

Service pages read the existing `provider_current_candidates` view: expired research and facts invalidated by a profile edit do not qualify. A company name never determines its category. Each company appears once per result set, regardless of offering count. Demos are excluded.

A profile enters the sitemap when it is not a demo, has at least 80 characters of overview, and has a location or services. A service/location page needs at least three qualifying companies to enter the sitemap and be indexable. Pages with one or two results are usable but noindex. These thresholds are guardrails, not a substitute for editorial review. Do not publish generic doorway pages or invent local availability, endorsements, credentials, reviews or prices.

Geography is based on explicit US city/state addresses or scoped coverage records. Cards distinguish `Based in` from `Recorded service area`. Confirm actual site coverage and availability with the provider. The `On Colabb` mark means a managed company account, not professional certification.

The discovery snapshot has a 60-second in-process TTL in production. Changes, expiry and deletions are reflected after that window. New eligible service/city combinations enter the sitemap automatically. No migration or copied SEO database is required.

Business-type pages use the recorded company type. Manufacturer product pages additionally require the corresponding researched product category. At least three eligible profiles are needed for indexation; empty categories return 404. These pages contain specific comparison guidance and link to the underlying company evidence.

Social search queries always use anonymous permissions, even for a signed-in HTML request. Private communities, drafts, deleted posts, demo records and archived communities/companies never enter public schema or sitemaps. Public comments omit removed/demo/archived authors' company records. Public social media uses the same authorization check before serving bytes, including conditional requests and generated previews. No storage objects or private attachments have been made public.

## Rendering and metadata

`apps/api/src/colabb-seo.ts` is the Colabb public-page resolver. It produces server HTML and the same metadata used during client navigation. Legacy Connect remains on its existing renderer.

Public marketing pages, company profiles, directories, service pages, posts, comments, communities, RFPs, open job briefs and help pages have meaningful server-rendered text and links. Landing pages and paginated discussion archives share their content between server and client. Help copy is shared too. Private workspaces expose a generic noindex shell, never proposals, exact job addresses, attachments or messages. Initial client hydration preserves valid server metadata if its refresh fails; navigating to a different page clears stale schema.

Every public page has a title, description, absolute canonical, robots metadata and Open Graph/Twitter metadata. The default 1200 × 630 `colabb-social-preview.png` uses the approved vector logo and Manrope. Posts use their first image or video thumbnail with actual dimensions when known; article dates reflect stored post timestamps. Organization logos have a raster version for crawler compatibility.

Structured data reflects visible content:

- Colabb: Organization, WebSite and WebPage (AboutPage for the story).
- Managed company accounts: ProfilePage and Organization, actual service OfferCatalog and breadcrumbs. Unclaimed third-party directory listings use WebPage and Organization instead of implying an affiliated account.
- Discovery: CollectionPage, ItemList and BreadcrumbList.
- Public discussion: WebPage with DiscussionForumPosting, company Organization author, dates, visible Comment records, ImageObject/VideoObject and actual interaction counts. Attachment-only posts without text/image/video retain ordinary WebPage markup.
- Public community and post archive: CollectionPage and ItemList of real linked discussions.
- Public RFP/job: WebPage with CreativeWork describing the business request; no employment JobPosting.
- Public portfolio: WebPage with a CreativeWork describing the company-authored case study, its visible description, photo and location, with Organization attribution and breadcrumbs. No fabricated publication dates.
- Claim: WebPage; individual claim pages reference the company Organization without exposing personal claim status or review evidence.
- Help: WebPage and breadcrumbs.

All public graphs include the same WebSite and Colabb Organization IDs. Company schemas use known locality/state information; no inferred street address, credential award, review aggregate or certification is generated. Video markup includes the published name, date, accessible poster and content URL; no invented duration.

No invented aggregate rating, LocalBusiness address, FAQ rich-result eligibility or employment JobPosting markup. These are company-to-company jobs, not employee vacancies. Google/Connect reviews stay separate in the product.

Crawl rules allow public page rendering and public company/social images. API JSON responses carry `X-Robots-Tag: noindex`; successful anonymous public image/video byte responses and previews allow indexing. Authentication continues to protect private resources. Hashed JS/CSS is cached immutably; build-time HTML fragments carry noindex. The sitemap uses real modification dates for posts/comments, communities, RFPs and jobs. Company pages omit `lastmod` because the current schema has no reliable timestamp covering every public company change.

## Domain migration boundary

Never add a legacy-host redirect by testing Express `req.hostname` alone: the upstream new-domain proxy currently sends the old `connect.sunhubapp.com` Host value. Such a redirect previously caused a loop on the canonical domain. Browser navigation normalizes the actual old hostname, and metadata/sitemap use `APP_ORIGIN`. A permanent old-domain HTTP redirect must be installed at the external hostname-aware edge after verifying the full routing chain. Do not claim that the migration has a verified HTTP 301 until both hostnames have been checked externally.

## Verification and measurement

- Run `npm run build` and `npm run test:ui`; `colabb-seo.spec.ts` covers no-JavaScript rendering, responsive layout, geography, clean pagination, sparse-page exclusions, schema escaping, aliases and SPA metadata. `colabb-public-indexing.spec.ts` exercises public discussion fields, image previews, privacy revocation, comment/archive pagination, manufacturer evidence, profile schema eligibility and public-vs-private job briefs in an isolated test database.
- Run `node tools/audit-colabb-seo.mjs https://colabb.sunhub.com` after release.
- The audit checks sitemap uniqueness/clean origins, real timestamps, sampled self-canonicals and schema, image availability, root redirect and private/filter noindex. `SEO_INCLUDE_SCHEMAS=1` also saves sampled graphs for external validator review. TLS validation must stay enabled.
- Submit `https://colabb.sunhub.com/sitemap.xml` in the verified Google Search Console and Bing Webmaster Tools properties. This requires access to those properties; publishing a sitemap is not the same as submitting it.
- Inspect the homepage, a provider, Ohio installation, a city page and page 2 in Search Console URL Inspection. Validate their structured data with Google's Rich Results Test and schema.org validator. Not all valid schema creates a Google rich result.
- Monitor indexed vs excluded pages, crawl errors, query impressions/clicks by service and location, landing-page job starts, and Core Web Vitals. Compare against a pre-launch baseline and review at 2, 4 and 8 weeks.
- Recheck low-result/expired pages and enrich missing services/coverage rather than widening geography by inference. Keep unique company content current and obtain relevant industry links through real partnerships and useful resources.

Answer-engine readiness follows the same foundations: accessible factual text, clear headings, provenance, accurate entities and navigable supporting pages. No special AI schema or `llms.txt` is required, and no ranking or AI citation is guaranteed.

## Answer-engine discovery release

- `/guides` links three substantive guides: choosing a solar company, choosing between a job and an RFP, and using Colabb as a solar business. The content describes the actual product and links to service, manufacturer, discussion and help pages. Illustrative scopes are explicitly examples, not live opportunities. No invented endorsements, available work or expert authors are used.
- Guide HTML is rendered on the server and reused by the app. Each guide has a self-canonical clean URL, an Article within the WebPage graph, linked Colabb authorship, and fixed editorial dates. Guide URLs and their real modification dates enter the sitemap. Footer/help links make them reachable without the sitemap.
- `/guides/<slug>.md` is generated from the same guide data. It has a canonical HTTP Link pointing to the HTML version and `X-Robots-Tag: noindex` to avoid duplicate search results. Unknown guide names return 404; this is not a general-purpose private-page exporter.
- `/llms.txt` is a small public navigation index, with links to the live company/service directories, public discussions, guides and sitemap. It is an optional convention for compatible tools, not a Google ranking signal or a substitute for HTML. It contains no copied company database or private API instructions. HTML advertises it with `rel=describedby`; guides advertise their Markdown alternative.
- `/network/feed.xml` is a standard RSS feed of at most 50 recent posts using the same anonymous permissions query as public HTML. It includes canonical post links, publication dates and company attribution. There are no attachments, personal email addresses or private workspace fields. XML is escaped, including a second HTML-escaping layer for descriptions that feed readers render as HTML. The feed is `no-store`; a community made private or a removed post disappears on the next request.
- The existing wildcard crawl rules also apply to search/answer crawlers. `Content-Signal: ai-input=yes` expresses permission for answer retrieval on public content. It does not change authentication or the existing edge-managed AI-training restrictions. Do not add an AI-only `Allow: /` group that silently discards the private-path restrictions.

### Delivery checks, December 10, 2026

Search Console's `sunhub.com` settings showed **Search generative AI: Include**. The already-submitted Colabb sitemap was processed successfully. These observations do not establish that every page is indexed or appears in AI answers.

Read-only Cloudflare inspection of the upstream `sunhubapp.com` zone showed Search **Allow**, Training **Disallow**, and Agents **Block on pages with ads**. OAI-SearchBot, Claude-SearchBot, PerplexityBot, Googlebot and BingBot were not individually blocked. Zone-wide crawler totals are not Colabb-specific crawl evidence. No zone-wide security, training, DNS or bot-policy setting was changed.

Ordinary anonymous requests and requests naming OAI-SearchBot, Claude-SearchBot, Googlebot and Bingbot received HTTP 200 with server HTML. A request naming PerplexityBot from our own network received HTTP 403, while its Cloudflare crawler policy was Allow and had no recorded requests in that view. A simulated user agent is not a verified provider IP; this result does not establish actual Perplexity crawler access. The research browser also could not retrieve Colabb through its remote fetch path. Keep those limits visible until provider fetch logs confirm access; never broadly bypass a WAF based only on a spoofed user agent.

### Measurement

Use Search Console's Colabb URL-prefix property or a page filter beginning `https://colabb.sunhub.com/` on the domain property. Record indexed pages, impressions, clicks and landing pages separately from crawl success. For business outcomes, count completed company claims, completed profiles and work responses; neither bot traffic nor a citation alone proves acquisition. Check a small fixed set of representative questions (finding Ohio installers, comparing manufacturers, posting a solar RFP and what Colabb does), record the date/platform and cited URL, and distinguish a retrieved source from a brand mention. No automatic monitor is installed by this release.

Primary references: [Google AI search guidance](https://developers.google.com/search/docs/fundamentals/ai-optimization-guide), [OpenAI crawler roles](https://developers.openai.com/api/docs/bots), [Perplexity crawlers](https://docs.perplexity.ai/docs/resources/perplexity-crawlers), [Anthropic crawler roles](https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler), [Schema.org Article](https://schema.org/Article), [llms.txt proposal](https://llmstxt.org/), [Cloudflare content signals](https://blog.cloudflare.com/content-signals-policy/).

Primary guidance: [Schema.org DiscussionForumPosting](https://schema.org/DiscussionForumPosting), [Comment](https://schema.org/Comment), [Organization](https://schema.org/Organization), [VideoObject](https://schema.org/VideoObject), [Google discussion markup](https://developers.google.com/search/docs/appearance/structured-data/discussion-forum), [profile markup](https://developers.google.com/search/docs/appearance/structured-data/profile-page), [AI search optimization](https://developers.google.com/search/docs/fundamentals/ai-optimization-guide), [sitemaps](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap), [domain moves](https://developers.google.com/search/docs/crawling-indexing/site-move-with-url-changes), [canonical URLs](https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls), [spam policies](https://developers.google.com/search/docs/essentials/spam-policies), [Open Graph](https://ogp.me/).

## Sharing

Posts, profiles, public portfolio projects and company claim pages have a common share control. Touch devices use native sharing when supported. Desktop and unsupported browsers offer a copyable link; denied clipboard access leaves the URL selected for manual copying. Links use the configured app origin and omit filters/tracking parameters. Sharing requires no account and grants no additional permissions to the recipient. Private post URLs retain their existing access controls and no public preview.

Company profiles and claim links use the recorded logo when available, with a branded fallback. Project pages use the actual project photo, falling back to the company logo. Unknown image dimensions are omitted rather than borrowing the default 1200 × 630 dimensions. The existing public post previews continue to use their media.

Verification: `tests/browser/colabb-sharing.spec.ts` covers anonymous sharing, clean canonical URLs, mobile native sharing, denied clipboard fallback, project schema/escaping/sitemap inclusion, aliases, and removal/archive/demo exclusions. Guidance: [Schema.org CreativeWork](https://schema.org/CreativeWork), [WebPage](https://schema.org/WebPage), [Web Share API](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/share), [Google noindex guidance](https://developers.google.com/search/docs/crawling-indexing/block-indexing).
