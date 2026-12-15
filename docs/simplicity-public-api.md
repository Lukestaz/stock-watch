# Simplicity public read API (proposed, not merged, not deployed)

Status: proposed in the PR that adds this file. Nothing here is deployed or enabled. This note is a design record; docs/simplicity-status.md remains the authoritative current status and still needs a link and a status entry once this is reviewed.

## Decision (owner, 2026-12-15 NZDT)

Open access: an unauthenticated, read-only endpoint so other projects (for example the Perplex investment project) can read official Simplicity unit-price observations.

## Design in this change

- Route: GET /api/public/v1/fund?series=<seriesId>. The existing origin-gated /api/v1/fund is unchanged.
- Implemented as an `open` option on createSimplicityRoute, so the series allowlist (DOWNLOAD_EVIDENCE), D1 requirement, refresh leases, backoff and seven-day stale limit are shared with the private route.
- Still gated by SIMPLICITY_READ_ONLY='true'. Requires D1; no upstream bypass on database failure.
- CORS: Access-Control-Allow-Origin '*', methods GET and OPTIONS, no credentials, no cookies read or set.
- Rate limit: the existing ACCOUNT_LIMIT binding with a separate key prefix, 'public-funds:' + client IP. This shares the binding's configured limit; it is not a separate quota. Unverified: the deployed limit values.
- Caching: Cache-Control 'public, max-age=300' on 200 responses only; errors and 503 stay no-store.
- Body: the existing snapshot and history plus a notice object: officialObservationsOnly true, executableSwitchPrice false, identityVerified false. Estimates and forward scenarios are not served here.

## Not established

- Tests have not been run locally or in CI at the time of writing. Check results for the PR head must be read before relying on this.
- Whether Simplicity's terms permit public redistribution of the unit-price files is unresolved.
- Fund identity is unverified for all 16 series and freshness is unchecked unless an expected date is supplied.
- Live behaviour, Cloudflare route precedence, edge caching and abuse patterns are unobserved.
- The CloudFront host is a CDN identifier and could change.

## Next steps

1. Read CI results for the PR head; fix failures without weakening tests.
2. Decide the redistribution question and the rate-limit values.
3. Review, then separate approvals for merge, a release pin and deployment.
4. Update docs/simplicity-status.md and AGENTS.md links after review.
