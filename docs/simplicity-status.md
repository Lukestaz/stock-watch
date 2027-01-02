# Simplicity feature handover

Checked 2027-01-02 NZDT. Read `build` in `/api/health` for the live version.

## State

- **Live build:** `0ec3fbc` (PR #62): https://github.com/Lukestaz/stock-watch/actions/runs/53281926010. The D1 schema is current, up to migration `0011`.
- **Enabled:** the Simplicity page, the public fund routes ([simplicity-public-api.md](simplicity-public-api.md)) and labelled estimates for 12 of the 16 series.
- **Off:** fund monitoring and fund alerts. Forward scenarios are not published.
- **Official prices:** the two-hourly job refreshes all 16 series. NZ Share, NZ Bond, NZ Cash and KiwiSaver Defensive were added in PR #62, and their first timed refresh is due 2027-01-02 11:40 UTC.
- **Estimates** are stored apart from official prices and scored when official prices arrive. The first scores, for 2026-12-24: all 12 official prices fell inside the 95% range, with an average miss of 0.18% against 0.25% for assuming no change, and closer on 8 of 12. That is one day, all after the US close, so it is too early to judge. Method and limits: [simplicity/nowcast-backtest.md](simplicity/nowcast-backtest.md).

## The two-hourly job

- A Cloudflare timer, `40 1-23/2 * * *` (UTC), starts it. The sums run in a Durable Object, `EstimatesRunner`, because [the free plan gives a timer 10 ms of CPU](https://developers.cloudflare.com/workers/platform/limits/).
- To check it, read `/api/v1/estimates/last-run` soon after an odd hour at :40 UTC. `failed` counts estimates and `refreshFailed` counts the four funds without estimates. It holds no prices.
- It also warns the owner when alert checks stop: [friends-alerts-status.md](friends-alerts-status.md).
- `.github/workflows/simplicity-estimates.yml` is a backup and can be run by hand. A repeated estimate is ignored. It failed on 30 and 31 December and 1 January UTC because the app returned HTTP 503. The last two fit the D1 limit being reached.
- **Rollback:** Cloudflare refuses a version without `EstimatesRunner`. Keep the class, or add a migration that deletes it. It stores only run and alert-check outcomes, so no estimates would be lost.

## Database use

- A fund refresh reads the stored history once and sends D1 only the prices that changed or were withdrawn.
- The fund routes reuse a successful answer for up to five minutes in each Worker instance, and never past the data's own one-hour freshness.
- The bulk route looks up each series by key. Cloudflare's figures for the first calls showed about 1,900 rows read a call, against about 45,000 before.

## Open

- Fund identity, freshness policy and redistribution terms.
- Estimates need more scored days, including some made before the US close.

Older records: [simplicity-history.md](simplicity-history.md).
