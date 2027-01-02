# Simplicity feature handover

## Current state, 2026-12-30 NZDT

- Live build, read from `/api/health` on 2026-12-30 at 10:39 UTC: `db7d52ef0ebb5a5feb30eba3ae840e0b1335021d` (PRs #54 and #55). The price Worker is on the same commit. The deploy step passed and registered both timers, but its check step failed on a mistake in the check script, so nothing was checked by that run: https://github.com/Lukestaz/stock-watch/actions/runs/52732465029. The corrected script was then run by hand against the live app and passed in full.
- Migration 0011 applied and verified: https://github.com/Lukestaz/stock-watch/actions/runs/52504078490. Recovery point 2026-12-29T10:47:11Z.
- Enabled: the read-only Simplicity page and the public single and bulk fund routes. Details and limits: [simplicity-public-api.md](simplicity-public-api.md).
- Off: fund monitoring and fund alerts. The estimates job also refreshes the feeds of its twelve series, because it reads them through the app. Forward scenarios are not published.
- Live: labelled estimates of unpublished prices for twelve of the sixteen series, through the current day, stored apart from official prices and scored once official prices arrive. The first scores, for 2026-12-24: all 12 official prices fell inside the 95% range, with an average miss of 0.18% against 0.25% for assuming no change, and closer than no change on 8 of 12. That is one day, all after the US close, so it is too early to judge. No estimate made before the US close has been scored.
- The app makes the estimates itself since `db7d52e`. Before that a GitHub schedule did, and GitHub started it twice in about 11 slots.
- Checked on the live page on 2026-12-29: twelve series show an estimate, a line for today and the chart strip. NZ Share, NZ Bond, NZ Cash and Defensive show none. Method, accuracy and limits: [simplicity/nowcast-backtest.md](simplicity/nowcast-backtest.md).
- Open: fund identity and freshness policy and redistribution terms.

## All sixteen feeds refreshed, 2027-01-02 NZDT

Written before deployment. Read `build` in `/api/health` for the live version.

The two-hourly job now also opens the four funds without estimates: KiwiSaver Defensive, NZ Share, NZ Bond and NZ Cash. Before this, Defensive, NZ Share and NZ Bond were last fetched on 29 December and showed prices to 23 December. The four are refreshed even when the estimates fail. `/api/v1/estimates/last-run` counts any that fail as `refreshFailed`. Stored data counts as fresh for one hour and the job runs every two, so the bulk route can still label a series `stale` between runs.

## Database use, 2027-01-02 NZDT

Live in `f130ad7` (PR #60).

- A fund refresh reads the stored history once and sends D1 only the prices that changed or were withdrawn. It used to read the history again after saving.
- The fund routes reuse a successful answer for up to five minutes in each Worker instance, and never past the data's own one-hour freshness. The bulk route looks up each series by key instead of scanning the whole table.
- The estimates job does not reuse answers, so its inputs are unchanged.
- Reasons, and the matching alert changes: [friends-alerts-status.md](friends-alerts-status.md).

## Estimates made by the app

Deployed 2026-12-30. Its first timed run is due at 11:40 UTC that day and had not been seen when this was written.

- A Cloudflare timer, `40 1-23/2 * * *` (UTC), starts the job every two hours. The sums run in a Durable Object, `EstimatesRunner`, because they take 51 to 139 ms a fund in Node and [the free plan gives a timer 10 ms of CPU](https://developers.cloudflare.com/workers/platform/limits/). [Durable Objects list 30 seconds a request](https://developers.cloudflare.com/durable-objects/platform/limits/). That limit is from the documentation and has not been observed on this account.
- No D1 migration, no new secret and no GitHub token. The method is unchanged, so `METHOD` stays `ridge-1`.
- `/api/v1/estimates/last-run` reports when the job last ran and its counts. It holds no prices.
- The GitHub workflow stays as a backup and for running by hand. A repeated estimate is ignored.
- Rollback: once `EstimatesRunner` is deployed, Cloudflare refuses a version without it. To go back to an older build, keep the class or add a migration that deletes it. It stores only the last run's outcome, so deleting it loses no estimates.
- Tested in the local Workers runtime on 2026-12-30 with live prices and an empty local D1: the first run stored 24 estimates with none failed, and the second added none. The local runtime needed compatibility date 2026-10-13, because it does not yet support the release's 2026-10-19.

To check it, read `/api/v1/estimates/last-run` soon after an odd hour at :40 UTC.

Older dated records: [simplicity-history.md](simplicity-history.md).
