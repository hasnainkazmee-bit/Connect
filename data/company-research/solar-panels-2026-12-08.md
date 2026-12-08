# Solar-panel manufacturers — 8 December 2026

This batch adds 100 researched, unclaimed manufacturer listings. It does not edit managed or archived companies, send outreach, or represent these manufacturers as Colabb members.

Each profile has a concise overview, a photovoltaic product line, origin information, and links to official company evidence. Headquarters, production sites, planned factories and distribution offices are distinguished. Unknown service areas remain empty instead of defaulting international manufacturers to the United States.

The 82 available official logos were visually reviewed and archived as optimized WebP files. The manifest binds every original image URL to the saved bytes with SHA-256. The other 18 profiles retain the normal initials fallback; the audit JSON lists them. No third-party logo hotlinks are published by this import.

Ten credential records retain their specific company or product scope. Three use published certificate documents; the other seven explicitly identify manufacturer-reported claims or model-datasheet statements. This is not independent certification verification. Tier 1 rankings and event attendance are not inferred.

Files:

- `solar-panels-2026-12-08.json`: import data and evidence URLs.
- `solar-panels-2026-12-08-audit.json`: logo provenance, hashes and unavailable artwork.
- `solar-panels-2026-12-08-logos/`: reviewed WebP artwork and manifest.

Import, dry run first:

```sh
node apps/api/dist/import-curated-companies.js --file data/company-research/solar-panels-2026-12-08.json --new-only --logo-dir=data/company-research/solar-panels-2026-12-08-logos
```

Add `--apply` only after the dry run reports exactly 100 `create unclaimed` actions and a database backup has been verified. The transaction rejects existing names, slugs and matching base/subdomains, including archived profiles. A failed transaction removes only the new asset objects it created. Repeating this batch with `--new-only` must fail without changing records.

Validation uses `tests/curated-companies.test.mjs` against a fresh isolated PostgreSQL database. It exercises the entire batch, dry-run behavior, duplicate and subdomain rejection, management-system versus product scope, local storage, managed/archive preservation, and rollback after a late database failure.
