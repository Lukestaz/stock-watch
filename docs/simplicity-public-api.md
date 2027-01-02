# Simplicity public read API

Both public routes are live. Current state: [simplicity-status.md](simplicity-status.md).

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

## Not established

- Whether Simplicity's terms permit public redistribution of the unit-price files. The owner chose open access; this is unresolved, not approved.
- Fund identity is unverified for all 16 series and freshness is unchecked unless an expected date is supplied.
- Abuse patterns, edge caching behaviour and the effect of public traffic on the dashboard's rate limit are unobserved. The single-fund and bulk routes share the one ACCOUNT_LIMIT binding's quota with other users of it.
- The CloudFront feed host is a CDN identifier and could change.
- Whether the Workers Free plan applies to the deployed app was stated by the owner and not read from the account.

## Next step

Decide the redistribution question and whether the public routes need their own rate-limit binding.

Evidence from December 2026: [simplicity-history.md](simplicity-history.md).
