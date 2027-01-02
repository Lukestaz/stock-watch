# Simplicity public read API

Status at 2026-12-28 NZDT: both public routes are live. The assistant read `/api/health` (build `4d7c46500a7f7db7fdaa4802b281e34e1626ec53`, database ready) and `/api/public/v1/funds?days=3` (HTTP 200) directly. In that bulk response KiwiSaver High Growth was `ok`, Conservative was `stale` (fetched 2026-12-03) and Growth, Balanced and Default were `missing`; later series were not read. This is the expected effect of having no scheduled refresh. Later sections that call the bulk route undeployed are historical.

## Decision (owner, 2026-12-15 NZDT)

Open access: an unauthenticated, read-only endpoint so other projects (for example the Perplex investment project) can read official Simplicity unit-price observations.

## Design: single-fund route

- Route: GET /api/public/v1/fund?series=<seriesId>. The existing origin-gated /api/v1/fund is unchanged.
- Implemented as an `open` option on createSimplicityRoute, so the series allowlist (DOWNLOAD_EVIDENCE), D1 requirement, refresh leases, backoff and seven-day stale limit are shared with the private route.
- Gated by SIMPLICITY_READ_ONLY='true'. Requires D1; no upstream bypass on database failure.
- CORS: Access-Control-Allow-Origin '*', methods GET and OPTIONS, no credentials, no cookies read or set.
- Rate limit: the existing ACCOUNT_LIMIT binding with a separate key prefix, 'public-funds:' + client IP. The deploy workflow configures that binding at 30 requests per 60 seconds; the public route shares that binding's limit and is not a separate quota.
- Caching: Cache-Control 'public, max-age=300' on 200 responses only; errors and 503 stay no-store.
- Body: the existing snapshot and history plus a notice object: officialObservationsOnly true, executableSwitchPrice false, identityVerified false. Estimates and forward scenarios are not served here.

## Design: bulk route

- Route: GET /api/public/v1/funds?days=N. Only an optional `days` parameter is accepted: a whole number from 1 to 90, default 30. Anything else returns 400.
- Code: worker/src/simplicity-bulk.mjs, wired in worker/src/account-runtime.mjs. It reads stored data only, in one D1 batch of three queries. It never refreshes a feed and makes no upstream fetch.
- Decision (owner, 2026-12-17 NZDT): the app runs on the Workers Free plan, which has a documented limit of 50 D1 queries per invocation (a batch counts as one), so refreshing up to 16 feeds in one request was rejected for this version.
- Window: the last N New Zealand calendar days including today, applied to the observation date (asOfDate). The response carries the window start, end and time zone.
- Per series, in catalogue order for all series in DOWNLOAD_EVIDENCE: seriesId, currency, status, fetchedAt, latestAsOfDate and the rows inside the window. Status is `ok` when the stored data is inside its one-hour retrieval TTL, `stale` when it is past it, and `missing` when the series has no stored fetch state or observations. latestAsOfDate is the latest stored observation date even when it falls outside the window. KiwiSaver and Investment series keep their own identities and rows.
- Rate limit: the same ACCOUNT_LIMIT binding with the key prefix 'public-funds-bulk:' + client IP; one hit per request.
- Caching and CORS: the same as the single-fund route, including the notice object and public caching on 200 only. A 200 is returned even when some series are stale or missing; database or limiter failure returns 503 with no-store.
- Database reads (added 2027-01-02): each series is looked up by key. The full 90-day window is read once and reused for up to five minutes per Worker instance, whatever `days` is asked for, so `generatedAt` is the time of that read and can be up to five minutes old. With public caching on top, an answer can be about ten minutes old.
- Updates: the app's two-hourly job refreshes all 16 series (the last four added 2027-01-02). Stored data counts as fresh for one hour, so a series can read `stale` between runs.

## Evidence

### Merged and tested

- PR #19 head `d74bd09` (read through the GitHub connector, 2026-12-16): 9 check runs succeeded and 1 (`publish-summary`) was skipped, as expected for a pull request. Test counts were not read.
- PR #20 (deploy pin to `ef74f96`, one file) was merged. Its check results were not read.
- PR #24 (bulk route) head `6789d61`, squash-merged as `4d7c465` (read through the GitHub connector, 2026-12-17): 9 check runs succeeded and 1 (`publish-summary`) was skipped. Test counts and job logs were not read; the connector has no log tool and a page fetch failed. The Simplicity workflow's `verify` job (run 49864504754) concluded success. That `worker/test/simplicity-bulk-route.test.mjs` ran is inferred from the workflow's path filters and its `simplicity-*.test.mjs` glob, not observed. Before CI, the route module alone was run in a scratch sandbox against a fake database.
- No `ci-results` record has been read for `ef74f96` or `4d7c465`.

### Deployed (owner-reported)

The owner pasted this job summary on 2026-12-16 at about 22:32 NZDT: deployed and verified `ef74f96ee94c3d27aef39d75c494f7678d26d870` to stock-watch-app; existing migrated D1 retained; verification, enrolment and schedule flags false; app cron empty; SIMPLICITY_READ_ONLY true; fund route HTTP 200; served simplicity.js lists the six added Investment series; NZ Cash fund route HTTP 200; public fund route HTTP 200 with CORS and preflight 204; no migrations, provider-secret changes or email sends.

Not read: the run number, run ID and job logs. The assistant's fetch of the Worker, including /api/health, failed, so the live build SHA was not independently read. The bulk route is not part of that deployment.

### Live response (owner-pasted, 2026-12-17 06:33 NZDT)

The owner reported a successful response from the single-fund route for `series=simplicity:kiwisaver:high-growth`. The pasted text was cut off inside `history`. What it shows: schemaVersion 1; currency NZD; downloadStatus passed; 909 rows; firstDate 2023-05-02 (price 1); asOfDate 2026-12-14; price 1.5974; fetchedAt 2026-12-16T17:33:27.650Z (06:33 NZDT on 2026-12-17); expectedAsOfDate null; freshness unchecked; benchmarkChecks empty; identityVerified false; alertEligible false.

Not seen: the `cache` and `notice` objects, the response headers, and any of the other 15 series. The latest observation date is three days before the retrieval date; with no publication schedule established, this is recorded as an observation, not as staleness.

## Not established

- Whether Simplicity's terms permit public redistribution of the unit-price files. The owner chose open access; this is unresolved, not approved.
- Fund identity is unverified for all 16 series and freshness is unchecked unless an expected date is supplied.
- Abuse patterns, edge caching behaviour and the effect of public traffic on the dashboard's rate limit are unobserved. The single-fund and bulk routes share the one ACCOUNT_LIMIT binding's quota with other users of it.
- The CloudFront feed host is a CDN identifier and could change.
- Whether the Workers Free plan applies to the deployed app was stated by the owner and not read from the account.

## Next steps

1. Decide the redistribution question and whether the public routes need their own rate-limit binding.
2. Decide whether stored data needs a scheduled refresh so the bulk route's statuses reflect current feeds. That needs a separate approval to enable a schedule.
