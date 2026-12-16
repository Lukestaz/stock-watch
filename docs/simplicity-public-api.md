# Simplicity public read API

Status at 2026-12-16 NZDT: merged to main (PR #19, squash `ef74f96`), deploy pin merged (PR #20, squash `491eae4`), and deployed per an owner-pasted job summary. The deployment was not independently verified by the assistant. Alerts, monitoring and the friends flags remain off.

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

Not read: the run number, run ID and job logs. The assistant's fetch of the Worker, including /api/health, failed, so the live build SHA and public route response were not independently read. The new post-deploy assertions had not run before this deployment.

## Not established

- Whether Simplicity's terms permit public redistribution of the unit-price files. The owner chose open access; this is unresolved, not approved.
- Fund identity is unverified for all 16 series and freshness is unchecked unless an expected date is supplied.
- Abuse patterns, edge caching behaviour and the effect of public traffic on the dashboard's rate limit are unobserved.
- The CloudFront feed host is a CDN identifier and could change.
- docs/simplicity-status.md has not yet been updated to link this note.

## Next steps

1. Read the deploy run (number, ID, logs) and a live /api/health response, and record them.
2. Read the `ci-results` record for `ef74f96` for the Simplicity test counts.
3. Decide the redistribution question and whether the public route needs its own rate-limit binding.
4. Update docs/simplicity-status.md with this state and a link.
5. Add the Perplex project instructions only after a successful live read.
