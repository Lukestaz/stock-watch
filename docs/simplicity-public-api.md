# Simplicity public read API

Status at 2026-12-17 NZDT: merged to main (PR #19, squash `ef74f96`), deploy pin merged (PR #20, squash `491eae4`), deployed per an owner-pasted job summary, and one live response read by the owner and pasted (see below). The assistant has not read the live route itself. Alerts, monitoring and the friends flags remain off.

## Decision (owner, 2026-12-15 NZDT)

Open access: an unauthenticated, read-only endpoint so other projects (for example the Perplex investment project) can read official Simplicity unit-price observations.

## Design

- Route: GET /api/public/v1/fund?series=<seriesId>. The existing origin-gated /api/v1/fund is unchanged.
- Implemented as an `open` option on createSimplicityRoute, so the series allowlist (DOWNLOAD_EVIDENCE), D1 requirement, refresh leases, backoff and seven-day stale limit are shared with the private route.
- Gated by SIMPLICITY_READ_ONLY='true'. Requires D1; no upstream bypass on database failure.
- CORS: Access-Control-Allow-Origin '*', methods GET and OPTIONS, no credentials, no cookies read or set.
- Rate limit: the existing ACCOUNT_LIMIT binding with a separate key prefix, 'public-funds:' + client IP. The deploy workflow configures that binding at 30 requests per 60 seconds; the public route shares that binding's limit and is not a separate quota.
- Caching: Cache-Control 'public, max-age=300' on 200 responses only; errors and 503 stay no-store.
- Body: the existing snapshot and history plus a notice object: officialObservationsOnly true, executableSwitchPrice false, identityVerified false. Estimates and forward scenarios are not served here.

## Evidence

### Merged and tested

- PR #19 head `d74bd09` (read through the GitHub connector, 2026-12-16): 9 check runs succeeded and 1 (`publish-summary`) was skipped, as expected for a pull request. Test counts were not read. That the new test file ran is inferred from the verification job's `simplicity-*.test.mjs` glob and its pass rule, not observed.
- PR #20 (deploy pin to `ef74f96`, one file) was merged. Its check results were not read.
- No `ci-results` record has been read for `ef74f96`.

### Deployed (owner-reported)

The owner pasted this job summary on 2026-12-16 at about 22:32 NZDT: deployed and verified `ef74f96ee94c3d27aef39d75c494f7678d26d870` to stock-watch-app; existing migrated D1 retained; verification, enrolment and schedule flags false; app cron empty; SIMPLICITY_READ_ONLY true; fund route HTTP 200; served simplicity.js lists the six added Investment series; NZ Cash fund route HTTP 200; public fund route HTTP 200 with CORS and preflight 204; no migrations, provider-secret changes or email sends.

Not read: the run number, run ID and job logs. The assistant's fetch of the Worker, including /api/health, failed, so the live build SHA was not independently read.

### Live response (owner-pasted, 2026-12-17 06:33 NZDT)

The owner reported a successful response for `series=simplicity:kiwisaver:high-growth`. The pasted text was cut off inside `history`. What it shows: schemaVersion 1; currency NZD; downloadStatus passed; 909 rows; firstDate 2023-05-02 (price 1); asOfDate 2026-12-14; price 1.5974; fetchedAt 2026-12-16T17:33:27.650Z (06:33 NZDT on 2026-12-17); expectedAsOfDate null; freshness unchecked; benchmarkChecks empty; identityVerified false; alertEligible false.

Not seen: the `cache` and `notice` objects, the response headers, and any of the other 15 series. The latest observation date is three days before the retrieval date; with no publication schedule established, this is recorded as an observation, not as staleness.

## Proposed, not implemented: bulk route

GET /api/public/v1/funds?days=30 would return the last N calendar days (NZ date, applied to asOfDate; default 30, capped) for all 16 series in one response, each with its own identity, snapshot, status (ok, stale or unavailable) and cache state, so one failing series does not fail the response. One limiter hit per request under a separate key. Same CORS, caching and notice rules.

Open decision (owner): read D1 only and flag series older than the one-hour TTL as stale (proposed default, no upstream fetches in the request), or refresh stale series with bounded concurrency (more code and tests; risk of slow responses, subrequest limits and a burst on the upstream host). No code, branch or test exists for this.

## Not established

- Whether Simplicity's terms permit public redistribution of the unit-price files. The owner chose open access; this is unresolved, not approved.
- Fund identity is unverified for all 16 series and freshness is unchecked unless an expected date is supplied.
- Abuse patterns, edge caching behaviour and the effect of public traffic on the dashboard's rate limit are unobserved.
- The CloudFront feed host is a CDN identifier and could change.
- docs/simplicity-status.md does not yet link this note. The connector cuts that file off at about 30 KB (it is about 33 KB), so it cannot be rewritten safely through it; the link needs adding by a tool that can edit part of a file.

## Next steps

1. Add a link to this note from docs/simplicity-status.md.
2. Read the deploy run (number, ID, logs) and a live /api/health response, and record them.
3. Read the `ci-results` record for `ef74f96` for the Simplicity test counts.
4. Decide the redistribution question and whether the public route needs its own rate-limit binding.
5. Decide the bulk route's refresh behaviour, then implement it as a separate small PR.
