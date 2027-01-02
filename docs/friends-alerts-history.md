# Friends email alerts history

Dated records, kept as written. They do not describe the current state: see [friends-alerts-status.md](friends-alerts-status.md).

## Warning when checks stop, 2027-01-02 NZDT

Written before deployment. Read `build` in `/api/health` for the live version.

- The fund estimates timer now also checks the alert timer, at 13:40, 15:40, 17:40, 19:40 and 21:40 UTC on weekdays. If the last alert check is more than 45 minutes old, the owner is emailed. This shares the once-a-day limit with the failing-checks email.
- `friendsAlerts.checksWorking` is also false while a check is overdue.
- One test email goes to the same address on the first estimates run after deployment. `friendsAlerts.warningEmailTest` in `/api/health` shows the outcome. `accepted` means Gmail took it, not that it was seen. Changing `TEST_EMAIL` in `worker/src/account-alert-health.mjs` sends another.
- Limit: if Cloudflare starts neither timer, or the app itself is down, no email is sent.

## Database limit fixes, 2027-01-02 NZDT

Live in `f130ad7` (PR #60), deployed 2027-01-02: https://github.com/Lukestaz/stock-watch/actions/runs/53278200271. The estimates run at 09:40 UTC that day finished without failures. Cloudflare's figures for the first bulk route calls showed about 1,900 rows read a call, against about 45,000 before.

Cloudflare's free D1 plan allows [5 million rows read and 100,000 written a day](https://developers.cloudflare.com/d1/platform/pricing/), shared by every app on the account. When the writes ran out on 30 and 31 December UTC, alert checks failed and nobody was told. PR #58 (live in `5994585`) stopped the largest cause, fund prices being rewritten every two hours. This change covers the rest:

- **Alert checks write less.** A check replays its one-minute price bars in memory and saves each watched stock once, instead of up to four writes a bar. In a local comparison on 54,000 random bars, old and new code left identical monitors, events and queued emails, with 336,912 rows written before and 23,712 after. That comparison is not part of the test suite.
- **Failing checks are reported.** Every check's outcome is stored outside D1, in a second object of the `EstimatesRunner` class. After two failed checks in a row the owner is emailed, at most once every 24 hours. The email goes to the `ALERT_TO_EMAIL` Worker secret, or to `GMAIL_USER` if that is absent. It does not count against the alert mail budget.
- **`/api/health` shows it.** `friendsAlerts.checksWorking` and `friendsAlerts.lastCheck` appear once a check has been recorded. The top-level `ok` does not depend on them.
- **Recovery.** A database failure at start-up no longer leaves alerts off until Cloudflare replaces the Worker instance.
- **Clean-up.** Each check also deletes expired sign-in attempts and sessions, up to 500 of each.

Limit: there is no overall cap against someone deliberately flooding the public pages.

Not yet observed: a real check on this version, or a real failure email. The first check is due 2027-01-04 13:00 UTC.

## Current state, 2026-12-30 NZDT

Live build: `db7d52e` (PRs #54 and #55), alerts on, with the Friday fix below. Deploy record: [simplicity-status.md](simplicity-status.md).

Earlier build, read from `/api/health` on 2026-12-29: `70feaa4` (PR #47), front end only. Alerts stayed on. Deploy run: https://github.com/Lukestaz/stock-watch/actions/runs/52294867377. The price Worker is on `655da69` (PR #44), which refetches daily closes soon after the US close. Previous app builds: `06e33d3` (PR #43): https://github.com/Lukestaz/stock-watch/actions/runs/52291027800, `aec3439` (PR #40): https://github.com/Lukestaz/stock-watch/actions/runs/52289018126, and `7778024` (PR #38), which added target editing while alerts are on: https://github.com/Lukestaz/stock-watch/actions/runs/52108532054. Before it, `325e861` (PR #36) and `2af2e8b` (PR #32), deployed about 00:54 NZDT with owner approval: https://github.com/Lukestaz/stock-watch/actions/runs/52104539550. `c8e4129` first turned alerts on at 00:33 NZDT: https://github.com/Lukestaz/stock-watch/actions/runs/52102164847.

**Alerts could not be used in `c8e4129` or `2af2e8b`.** The flags were on and `/api/health` reported ready, but every alert settings request returned HTTP 500. The code used `redirect:'error'`, which Node accepts and the Workers runtime rejects. The scheduled price check used the same option and would have failed too. The post-deploy check only asserted that the routes were not 503, so a 500 passed.

### Fix (PR #36, live in `325e861`)

Deployed 2026-12-28 with owner approval: https://github.com/Lukestaz/stock-watch/actions/runs/52106856619. Signed out, all three alert routes returned 401 and 40 price requests in a row returned 200.

- Outgoing requests use `redirect:'manual'` and treat a redirect as a failure. A test bans the rejected option from Worker code.
- Reading or changing alert settings has its own allowance of 60 a minute. It previously shared the 5 a minute email registration allowance.
- The 30 second cooldown between a user's price alerts is removed. With a check every 15 minutes it let only one of several simultaneous hits out per check, and queued alerts expire after two hours. The caps of 5 a minute (shared) and 10 a day per user are unchanged.
- The page waits 5 minutes from its own last request before asking for prices again. It previously used the age of the cached data, so a closed market caused a full refetch every minute. Price Worker limits rise from 30 to 120 a minute. Provider budgets are unchanged.
- The deploy check now requires HTTP 401 from all three alert routes when signed out.

The full journey was run locally in the Workers runtime (Miniflare) with a test D1 database, fake SMTP and fake market data: load settings, verify an address, turn on ten stocks, run the schedule, send alerts.

Not yet observed: a scheduled run, its CPU use, or a real email. The first scheduled run is due 2026-12-28 13:00 UTC.

### Review findings

1. **Watchlist failed to load with an active alert.** Fixed in PR #29. The list stayed read-only while alerts were on until the change described below. PR #28 now pins a release that has the fix.
2. **429 bursts.** The app called the price Worker without a client address, so all visitors shared one 30 per minute limit. The app now forwards `CF-Connecting-IP` over the existing service binding. The shared upstream limit still applies. Not yet observed in production.
3. **The legacy GitHub monitor misses alerts.** It is scheduled every 15 minutes on weekdays, but GitHub started it once or twice on most December days. It alerts only on bars up to 60 minutes old and still advances past older ones. Evidence: LUNR (target $10) had a daily low of $9.85 on 2026-12-24. `state/monitor.json` shows the target alert armed before and after that day, and no target event. PR #30 now sends missed target hits for up to 24 hours, labelled as late. Longer gaps can still miss hits.
4. **Possible duplicate legacy alerts.** `scripts/monitor.py` retries every failed send up to three times, including sends whose outcome is unknown. The account dispatcher does not. Fixed in PR #55: a send with an unknown outcome is recorded and not repeated.
5. **D1 limits.** Cloudflare now lists 1,000 D1 queries per Free invocation, not 50 (https://developers.cloudflare.com/d1/platform/limits/). From reading the code, 20 symbols with a full backlog could need close to 900 batches. The 10 ms Free cron CPU limit (https://developers.cloudflare.com/workers/platform/limits/) is still unmeasured and is the larger risk.

### UI and usability changes, 2026-12-28 (front end only, live in `2af2e8b`)

- The Account panel hides email setup once an address is verified, and each stock card has an email alert button for signed-in users.
- Alert and watchlist changes now refresh each other, so no manual reload is needed.
- Copy no longer says scheduled alerts are inactive or unchanged.
- Asking for a code for a different address warns first that it pauses current alerts.
- Lists can be edited while alerts are on (live in `7778024`). Changing a target keeps that alert on, re-arms it at the new price and drops emails queued for the old target. Other alerts are untouched. Removing a stock turns its alert off, and undo restores the stock with its alert off. Before this, one active alert locked the whole list. No migration.

### Check frequency

Account alerts are checked by the app's Cloudflare timer every 15 minutes from 13:00 to 21:59 UTC, meant for weekdays.

**Friday was missed in every release up to `4741881`.** The timer was `*/15 13-21 * * 1-5`. [Cloudflare counts Sunday as 1](https://developers.cloudflare.com/workers/configuration/cron-triggers/), so it runs Sunday to Thursday and skips Friday's US session. `db7d52e` uses `mon-fri`. The GitHub monitor's `1-5` is correct, because GitHub counts Monday as 1.

The older GitHub monitor has the same 15 minute setting for its own fixed list, but GitHub started it only once or twice on most days in December.

### Second UI pass, 2026-12-29 (front end only, tested, not deployed when written)

- One range control sets every stock chart and is remembered on the device. The range buttons on each card are gone.
- Watchlist rows are one line. Save appears only when a target has changed. Enter saves and Escape restores the saved target.
- The repeated saved message is gone, and warning colour is used only for problems.
- The fund page shows price and chart in one panel with round axis values, and the recent prices sit beside it on wide screens.
- The ticker catalogue is requested once per page load instead of twice.
- The alert panel says how often prices are checked.

### Next steps

1. Check the first scheduled runs for CPU limit errors.
2. Confirm one verification email and one price alert arrive on the owner's account.
3. Confirm an alert check runs during a Friday US session.

The workflows now use action versions built for Node 24.

Everything below is dated history.

Checkpoint: 2026-12-08 NZDT, early morning (previous checkpoints 2026-12-07, 2026-12-01 and 2026-11-27). Main was at `3a6d379` when this was written (the squash merge of PR #15, after PR #14 as `c185b91`). This is a repository handover, not proof of production health. Verify the branch, commit and latest checks before relying on it.

## Revisions

- PR #7 (`feat/friends-alerts-integration` into `main`) was squash-merged into main as `ca948d2` (`ca948d28e35064861addcfec177d2284c17a870b`). It is no longer a draft. Its last head read before the merge was `d88b3c6`, a docs-only commit after the last friends code head `38291b8`. Earlier history, as recorded before the merge: branch created from main `8b326d2`, main merged into it on 2026-11-26 with no conflict (head `a5f3dbb`), and PR #8 (Simplicity CloudFront feeds) had already been squash-merged as `30aa076`. I did not diff `38291b8` against `a5f3dbb`, so the absence of friends code changes in that main merge is inferred.
- PR #9 was squash-merged as `e51f82d`. It added the manual workflow "Deploy Stock Watch app", pinned to `ca948d2`. Its generated config did not set `SIMPLICITY_READ_ONLY` (see PR #13).
- PR #10 was squash-merged as `ffe9ec7`. It changes only the post-deploy verification in that workflow: a bare `GET /api/v1/watchlist` must return 403, and the same request with `Sec-Fetch-Site: same-origin` must return 401.
- PR #11 was squash-merged as `ac90f59`, and PR #12 as `f612eb0`. Both are docs-only updates to this document.
- PR #13 was squash-merged as `82fd307`. It changes only the deploy workflow: the generated vars gain `SIMPLICITY_READ_ONLY: 'true'`, the confirmation text becomes `DEPLOY stock-watch-app ca948d2 ALERTS-OFF SIMPLICITY-READ-ONLY`, and a post-deploy check asserts `GET /api/v1/fund?series=simplicity:kiwisaver:high-growth` is not 404 and is 200 or 503.
- PR #14 was squash-merged as `c185b91`. Docs only: it records PRs #10 to #13, the red then owner-reported green deploy runs, and the owner's browser observations in this document and in `docs/simplicity-status.md`.
- PR #15 (`feat/simplicity-show-all-investment-series`) was squash-merged as `3a6d379` (`3a6d379257ad7124dc523e8862024c18878cb561`) on 2026-12-07. It adds six Investment series to the Simplicity page dropdown and updates the browser spec (`site/simplicity.js` and `tests/dashboard/simplicity.spec.mjs` only). It is not deployed: the deploy workflow is pinned to `ca948d2`, so production is unchanged.
- PR #16 (`docs/price-429-and-monitor-snapshot`) is this update. It was open when this was written; whether it has merged is for the repository to show.
- Draft PR #4 (`feature/multi-user-alerts`), head `06cd935`: the original work. Unmerged and unchanged.
- Capacity-full feedback: API and store changes in `692a6dc`; client change, new tests and status edits in `38291b8`.
- PR #4 worker documents: 14 files copied verbatim from `06cd935` (see below).

## Observed facts

| Fact | Source and method |
|---|---|
| Production D1 `d1_migrations` lists 11 names: `0001_accounts`, `0002_write_token`, `0003_identity`, `0004_price_cache`, `0005_account_alerts`, `0005_simplicity`, `0006_alert_email_challenges`, `0007_verification_mail_budget`, `0008_verification_requests`, `0009_account_alert_monitors`, `0010_account_email_dispatch`. | Output of the `Inspect production D1 schema` workflow (metadata only) run on main at `8b326d2`, supplied by the repository owner on 2026-11-26. I did not run it myself. |
| Production has the friends tables and the added delivery and reservation columns (`claim_token`, `claim_until`, `dispatch_token`, `send_started_at`, `last_error_category`, `consent_revision`, `purpose`). | Same report. |
| The `worker/migrations` directory has the same 11 filenames. The six friends migrations are byte-identical (git blob SHA) to PR #4's. | GitHub connector directory listing compared with the report. |
| Friends `worker/src` modules, the three UI files, all 18 friends test files, the 12 friends workflows and the staging build script matched PR #4 by git blob SHA when compared. `account-alert-consent-api.mjs`, `account-alert-store.mjs`, `site/account-friends-email.mjs` and `account-symbol-capacity.test.mjs` have since been edited for capacity-full feedback and no longer match. | GitHub connector, compared after each push. |
| `worker/src/account-runtime.mjs` and `worker/test/account-runtime-friends-integration.test.mjs` are hand-written and not copies. | Reviewed from the commit diff `a849bac`. |
| The 14 PR #4 worker documents match PR #4 at `06cd935` by git blob SHA. `VERIFICATION_PREVIEW.md` was restored in `d88b3c6` after a retyping error and has blob SHA `93e3eda`, the same as PR #4. | GitHub connector directory listings and a file read, 2026-11-27. |
| CI on PR #7 at `d88b3c6`: all 19 checks completed, 17 succeeded, 2 `publish-summary` jobs skipped, none failed. `verify`, `browser-tests` and `adapter` are among those that succeeded. | GitHub check runs read through the connector on 2026-11-27 NZDT. Runs are attributed to `d88b3c6` by start time, not from a SHA in the check data. Job logs were not read, so there are no test counts. Earlier heads: at `9aaf5b9`, `692a6dc` and `38291b8`, `verify` failed (Simplicity feeds returned HTTP 404 HTML) with 16 other checks succeeded; at `a5f3dbb` all 19 completed with none failed. |
| Simplicity verification job on main at `ca948d2`: run 45910733530 (number 41, attempt 1), recorded 2026-11-26T23:25:07Z, job result success. Simplicity tests 82 of 82 passed, account tests 299 of 299 passed, UI syntax check passed, and all 16 feed series returned HTTP 200 and parsed with an as-of date of 2026-11-25. The record states `deployed`, `remoteMigrationApplied` and `alertsActivated` all false. | `simplicity/latest.json` on the `ci-results` branch, read through the connector on 2026-12-01. `sourceSha` and `sourceRef` (`refs/heads/main`) matched `ca948d2`. A latest pointer verifies only the commit it names. |
| The browser-job pointer on `ci-results` read on 2026-12-01 named commit `51e99d3` on main (run 43551507860, number 7, 2026-11-14, success, 40 of 40 passed), which predates `ca948d2`, so no browser-job result for `ca948d2` was recorded there. | `simplicity-browser/latest.json` on `ci-results`, read through the connector on 2026-12-01. Superseded for `3a6d379` by the record below. |
| Post-merge records on main at `3a6d379` (PR #15): the Simplicity browser job, run 47799508093 (number 15, attempt 1), generated 2026-12-07T10:23:45Z, passed 42 of 42 (21 in desktop Chromium and 21 in mobile WebKit; zero failed, flaky or skipped). The Simplicity verification job, run 47799507783 (number 43, attempt 1), recorded 2026-12-07T10:23:31Z, passed: Simplicity tests 82 of 82, account tests 299 of 299, UI syntax check, and all 16 feed series at HTTP 200 and parsed with an as-of date of 2026-12-03. The verification record states `deployed`, `remoteMigrationApplied` and `alertsActivated` all false. | `simplicity-browser/latest.json` and `simplicity/latest.json` on `ci-results`, read through the connector on 2026-12-08 NZDT; `testedCommit` and `sourceSha` matched `3a6d379`, and `sourceRef` was `refs/heads/main`. These ran on CI runners with synthetic or public data, not against the deployed Worker. Feed freshness is unchecked; the as-of date is the latest observation, not an expected publication date. |
| No `ci-results` record was read for `e51f82d`, `ffe9ec7`, `ac90f59`, `f612eb0`, `82fd307` or `c185b91`. Per `docs/automation-outcomes.md` the publishers cover Simplicity jobs only, so the deploy workflow's results are not published there, and a missing record is not evidence of success or failure. | `docs/automation-outcomes.md` and the `ci-results` pointers above. |
| Actions list excerpt (9 of 864 runs): "Deploy Stock Watch app" #49, run manually by the repository owner on main, Nov 27 at 2:05 PM NZDT, failed after 51 s. "Assembled verification and preview tests" #34 (15 s) and "Friends staging build tests" #20 (9 s) succeeded on the push of `ca948d2`, Nov 27 at 12:24 PM NZDT. Scheduled "Monitor stock alerts" #81 (Nov 28) and #82 (Dec 1, 4:46 PM) and "Refresh ticker catalogue" #46 to #49 (Nov 28 to Dec 1) succeeded. No Deploy run newer than #49 appeared in that excerpt, which was captured before the later deploy re-run. | Text pasted by the repository owner on 2026-12-01 from the Actions tab. The excerpt is partial (the Simplicity verification run is not in it), so absence of other runs from it proves nothing. Run IDs and commit SHAs for these runs were not shown. |
| Main after `82fd307` and before PR #14: ten commits, all by github-actions[bot] (five "Refresh public ticker catalogue", five "Update price snapshot and alert state"), the last `eb312c3` at 2026-12-06T18:53:13Z. No human, workflow, code or docs commit landed in that range. After that, PR #14 landed as `c185b91` and PR #15 as `3a6d379`, and no other commit appeared on main between them or after them up to 2026-12-08 NZDT. | `list_commits` on main since 2026-12-01 and again since 2026-12-07 09:00 UTC through the connector. Commit contents of the bot commits were not read. |
| In the "Simplicity feed diagnostics" workflow, `verify` failed at `38291b8` on feed 404s that do not exercise friends code (inferred from the step name and output). It passes at `a5f3dbb` and `d88b3c6`, and the `ca948d2` verification record above shows all 16 feeds at HTTP 200. That PR #8's CloudFront fix is the reason is an inference, because the logs were not read. | Owner-supplied step output on 2026-11-26, GitHub check runs and the `ci-results` record, as above. |
| In the `adapter` job at `38291b8`, the six new tests in `account-capacity-feedback.test.mjs` (numbered 101 to 106) and the five new diagnosis tests in `account-symbol-capacity.test.mjs` (numbered 255 to 259) reported `ok`. | Log output pasted by the repository owner on 2026-11-26 and searched by me. TAP summary totals were not found, so totals are not recorded. The equivalent logs at `a5f3dbb` and `d88b3c6` were not read. |
| The first flags-off deploy run of "Deploy Stock Watch app" for `ca948d2` (#49) ended red. Its earlier assertions passed: health, four assets, and three friends routes returning 503. It failed at the last one: a bare Node `fetch` to `/api/v1/watchlist` received 403 where the script expected 401. | Run result and failure output reported by the repository owner. |
| The 403 comes from the router's origin check, which refuses an account-path GET that has no `Origin` header and no `Sec-Fetch-Site: same-origin`. That code is unchanged by PR #7. | Reading `worker/src/account-app.mjs`. |
| After PR #13 merged, the owner ran the deploy workflow on main with the new confirmation text and reported the run green. Every assertion in the script, including the corrected 403 and 401 checks and the new fund-route check, is therefore reported as passing on the real Worker. | Owner report on 2026-12-01 23:07 NZDT. The run number, run ID, step summary and the HTTP status the fund route returned (200 or 503) were not supplied, and the job log was not read. I did not verify that the run used `82fd307`. |
| The workflow's generated configuration sets `FRIENDS_ALERTS_ENABLED`, `FRIENDS_ENROLLMENT_ENABLED` and `FRIENDS_SCHEDULE_ENABLED` to `'false'`, `SIMPLICITY_READ_ONLY` to `'true'` (since PR #13) and `crons` to `[]`. The runs make no migration, no provider-secret change and no email send. | Workflow file at `ca948d2` and at `82fd307`, read through the connector. This shows configuration, not the deployed bindings, which were not inspected. |
| Production `/api/health` reported build `ca948d28e35064861addcfec177d2284c17a870b`, mode `account-preview`, and database bound and ready, after the first deploy. I did not read the health response after the re-run. | Response pasted by the repository owner; the time of the fetch was not recorded. The re-run's own post-deploy step checks the build, mode, database and absence of friends capability flags. |
| After the first flags-off deploy, the Simplicity funds page showed "Fund preview is not enabled on this deployment." That message appears only for an HTTP 404 from `/api/v1/fund`, and the route returns 404 unless `SIMPLICITY_READ_ONLY` is `'true'`. The first deploy's generated config did not set it. After the re-run the owner reported the page looks good; no fund, price or date detail was supplied. | Owner screenshot at 23:00 NZDT on 2026-12-01; reading `site/simplicity.js` and `worker/src/simplicity-route.mjs` on main. That the missing var caused the 404 is an inference, as the deployed bindings were not read. |
| Owner browser observations on 2026-12-01 (22:49 to 23:08 NZDT): the signed-out page loaded and offered Google sign-in; sign-in completed and the menu read "Signed in · cloud watchlist"; the Account panel text said account edits save to the cloud and guest edits stay on the device, with no friends or email-alert section in the text supplied. | Owner screenshots and pasted text. Only a menu and part of the panel were seen, so absence of a friends panel is provisional. Watchlist contents are deliberately not recorded here. |
| After sign-in, and again after adding a stock, several price cards showed "Rate limited; retry shortly (HTTP 429)" and a status line reported 8 failed lookups with older data retained. All cards filled in within about a minute without action. The owner later reported seeing no 429s (2026-12-07 22:49 NZDT, no detail supplied). | Owner screenshots and reports. No request counts or logs were read. |
| Code reading of the 429 path (main at `c185b91`, deploy workflow and app Worker at `ca948d2`): the deploy workflow rewrites the price endpoint in `site/market-data.js` from the price Worker's URL to `/api`; the app Worker's `/api/v1/stock` forwards to the price Worker over a service binding (`PRICES`) and does not apply `ACCOUNT_LIMIT` on that path; the price Worker applies `CLIENT_LIMIT` (30 per 60 s, keyed by the `CF-Connecting-IP` header, or `unknown` if absent) before its cache lookup, and `UPSTREAM_LIMIT` (30 per 60 s, one global key `provider-fetch`) on an edge-cache miss, and returns 429 with `Retry-After: 60` for either; the page makes one request per symbol, three at a time, caches a result for 5 minutes, and waits at least 60 s before retrying a failed symbol. | Files read through the connector on 2026-12-07: `.github/workflows/deploy-app.yml`, `worker/src/account-app.mjs`, `worker/src/account-runtime.mjs`, `worker/src/index.mjs`, `worker/src/price-cache.mjs`, `worker/wrangler.jsonc`, `site/market-data.js`. These show repository configuration, not the deployed Cloudflare limits. |
| The monitor panel reported email and WhatsApp as "configured, delivery unverified", prices delayed at least 15 minutes, and that scheduled alerts use repository configuration, not account targets. It showed "Monitor run 2026-11-26T22:16:04Z · Backend report: OK". | Text pasted by the owner on 2026-12-01. |
| Code reading of the monitor timestamp: `scripts/monitor.py` writes `updated` (the run time) into `site/data.json` on every run; `monitor.yml` commits `site/data.json` and `state/` to main when they change; the deploy workflow copies `site/` from the pinned commit `ca948d2` into the Worker's static assets; the Pages workflow publishes only `legacy-pages`. The last `site/data.json` commit reachable from `ca948d2` is `25e7ac9` at 2026-11-26T22:16:06Z, two seconds after the panel's run time. | Files and `list_commits` (path `site/data.json`, up to `ca948d2`) read through the connector on 2026-12-07. The `data.json` contents at that commit were not read, and that the panel reads `/data.json` was not checked. |
| Several commits with the monitor's message fall outside the monitor's cron window (weekdays 13:07 to 21:52 UTC): for example 2026-12-05T03:03:06Z (a Saturday) and 2026-12-02T11:44:56Z. The earlier 2026-11-26T22:16:06Z commit is also just outside it. | `monitor.yml` and `list_commits` through the connector, 2026-12-07. Whether manual dispatches or another workflow explains this was not checked. |
| PR #15 at head `572f7f6`, before merge: seven check runs completed 2026-12-07 (about 10:01 to 10:03 UTC): two `browser-tests` succeeded, `verify` succeeded, `staging-build` succeeded, three `publish-summary` skipped (expected for a pull request), none failed. The runs are attributed to `572f7f6` by start time. | GitHub check runs read through the connector on 2026-12-07 NZDT. Job logs were not read, so there are no test counts for these runs; the post-merge ci-results record above supplies counts for `3a6d379`. |
| The corrected PR #10 assertions have not been run locally on Node 22. They ran on the real Worker in the owner-reported green re-run. | My own earlier local mock on Node 20, and the owner report above. |

## What is implemented (merged and deployed flags-off, not enabled)

- Email destination registration and one-time verification, with account-bound sessions, hashed challenges, request admission limits and a shared mail budget.
- Per-stock email opt-in and opt-out with revision checks, an enrolment gate, a paused-selection guard and a 20 distinct symbol email-alert limit shared across all accounts.
- A capacity-full response (HTTP 409 with code `capacity-full`) and panel message, distinct from the generic conflict. The new store method is read-only and reveals no counts or symbols.
- Alert evaluation from delayed one-minute bars (15 to 60 minutes old), an account-scoped outbox with leases, final eligibility rechecks and recorded outcomes, and a Gmail SMTP transport.
- A scheduled handler and delayed market source, wired through the account runtime behind default-off flags.
- Account-panel UI that mounts only when `/api/health` reports `friendsAlerts.verificationReady === true`.

## Evidence scope

Tests use local SQLite with the full migration chain, fake SMTP sockets, seeded sessions and observations, mocked fetches and a fake DOM. They show the logic and isolation rules behave as designed in those conditions. They do not establish actual Cloudflare D1 behaviour, Gmail delivery or TLS in the Workers runtime, Alpaca SIP entitlement, cron operation, the panel in a real browser, or a real two-account journey. The flags-off deploy shows the build serves health, assets and disabled routes; it does not exercise the alert path.

## Current state

| State | Status |
|---|---|
| Committed | Yes. |
| CI-tested | On main at `3a6d379` (PR #15): the Simplicity browser job passed 42 of 42 and the Simplicity verification job passed (82 of 82 Simplicity tests, 299 of 299 account tests, UI check, 16 of 16 feeds at HTTP 200), per `ci-results`. Earlier: the verification job passed on main at `ca948d2` (run 45910733530). At the last PR #7 head read (`d88b3c6`): 19 checks completed, none failed. The friends staging and assembled-verification workflows succeeded on the `ca948d2` push (owner-supplied Actions excerpt). No result was read for the deploy workflow's later runs. The capacity-full tests are evidenced as `ok` only by the owner-supplied `adapter` log at `38291b8`. |
| Merged | Yes. PR #7 as `ca948d2`, PR #9 as `e51f82d`, PR #10 as `ffe9ec7`, PR #11 as `ac90f59`, PR #12 as `f612eb0`, PR #13 as `82fd307`, PR #14 as `c185b91`, PR #15 as `3a6d379`. PR #16 (this update) was open when written. |
| Deployed | `ca948d2` with all friends flags false, no cron and `SIMPLICITY_READ_ONLY` true, per the workflow configuration and the owner-reported green re-run. Health after the re-run was not read. Nothing newer than `ca948d2` is deployed, so PR #15's change is not live. |
| Verified | Partly. The re-run is owner-reported green, which covers health, assets, the three 503 routes, the 403 and 401 checks and the fund-route check. Signed-out and signed-in browser checks are partly done (see Observed facts); the friends panel was not fully inspected. |
| Enabled | Friends alerts: no. Verification, enrolment and schedule flags are false and the app cron is empty, as far as the configuration shows. The read-only Simplicity fund API: yes (flag true in the generated config). |

## Unknown

- Cloudflare-side secrets, bindings and rate-limit settings were not inspected. The flag states rest on the workflow configuration and the owner-reported results.
- The re-run's number, ID, step summary and the fund route's HTTP status.
- Workflow results on main for the deploy workflow's later runs and for the non-Simplicity workflows after `ca948d2`. The `ci-results` pointers do not cover them, and the connector cannot list workflow runs.
- Whether the price Worker receives a client IP on requests forwarded over the service binding. If it does not, every browser using the app shares one `unknown` bucket. Also unknown: the watchlist size and request counts behind the observed 429s, which is why the cause is a reading of the code and not a measurement.
- That the panel's "Monitor run" time is read from `/data.json`, and why monitor-message commits fall outside the cron window.
- Whether production's own Simplicity refresh was affected by the feed problem, and whether it is healthy now.
- Real delivery, quota behaviour and entitlement limits for Gmail and the market-data provider.

## Decisions recorded

- Migration filenames follow the production ledger. Do not renumber applied migrations.
- The friends layer stays off unless `ACCOUNTS_ENABLED` and `FRIENDS_ALERTS_ENABLED` are exactly `'true'`. Scheduling and enrolment need their own flags.
- Email is the only account channel. WhatsApp account delivery is not available.
- A failing check is not weakened or skipped to obtain a pass. The wrong 401 assertion was corrected to match the router's documented behaviour, with the same-origin 401 case kept.
- The capacity message must not imply an account's own count, because the limit counts distinct symbols across all accounts.
- The deploy so far was validation bootstrap, not alert activation.
- The deploy workflow's generated config is the source of production vars. Omitting a var can switch a feature off (observed once with `SIMPLICITY_READ_ONLY`), so any var the live app needs must be listed there, and the confirmation text names what each deploy turns on.
- The deploy workflow is pinned to a release SHA. Merging to main does not change production, and showing newer code live needs a separate reviewed pin and approval.

## PR #4 worker documents

These 14 files were copied verbatim from PR #4 (`feature/multi-user-alerts` at `06cd935`) into `worker/`. Ten other PR #4 documents were already present with matching blob SHAs. The copied files describe PR #4 as it was written, including earlier states. Where they conflict with this document, this document governs.

`ACCOUNT_ALERT_PRODUCER.md`, `ACCOUNT_EMAIL_DISPATCH.md`, `ALERT_DESTINATION_API.md`, `ALERT_DESTINATION_INTEGRATION.md`, `ALERT_DESTINATION_STORE.md`, `BUDGETED_VERIFICATION.md`, `FRIENDS_FLOW_INTEGRATION.md`, `FRIENDS_RUNTIME.md`, `FRIENDS_UI_RELEASE.md`, `GMAIL_VERIFICATION_SERVICE.md`, `MULTI_USER_ALERTS.md`, `SYMBOL_CAPACITY.md`, `VERIFICATION_MAIL.md`, `VERIFICATION_PREVIEW.md`.

## Known gaps

- Capacity-full feedback passes its tests in local SQLite and fake DOM conditions. It has not been exercised against real D1 or in a real browser. The diagnosis runs after a failed write, so a slot freed in between can produce the generic conflict message instead.
- `SYMBOL_CAPACITY.md` (copied from PR #4) still describes capacity refusals as generic conflicts. Capacity-full feedback supersedes that. Other copied documents describe earlier states as unwired; `FRIENDS_RUNTIME.md` and `FRIENDS_UI_RELEASE.md` describe the wired default-off state.
- `migrate-production-friends-schema.yml` on main asserts a baseline of only migrations `0001` to `0004` and pins an old revision. Production already has all 11, so it was removed on 2026-12-30 with the other finished one-off workflows.
- The deploy workflow is pinned to `ca948d2` and its confirmation text. Automatic app deployment is paused pending a reviewed release policy.
- The deployed page requests prices one symbol per request through the app Worker to the price Worker, whose per-client and upstream limits are each 30 requests per 60 seconds (repository configuration). A watchlist of more than about 30 symbols can exceed that in one refresh, and a failed symbol is retried no sooner than 60 seconds later. Request fan-out against those limits has been read from code but not measured. Options (not started, each needing its own change and approval): pace or batch client requests, raise the limits, or forward the client IP so each user has a separate bucket.
- The deployed app serves a `site/data.json` baked in at the pinned commit, so the panel's monitor time and legacy targets are frozen until the next app deploy. The monitor itself runs from the repository and keeps committing to main.
- Event and outbox history retention policy is not defined.
- Gmail and market-data usage is not counted against legacy jobs sharing the same accounts.

## Activation gates

Each needs separate, action-specific approval. Passing CI is not enough. Production already runs the flags-off build, so gate 1 is the only one that may be met; the rest are not started.

1. `verify` passes at `d88b3c6` (logs not read; the likely cause is main's PR #8 fix, which is inferred). Confirm from the log if this gate is relied on.
2. Provision separate staging resources (origin, Google client, D1 database, Worker, rate-limit namespace). The build helper refuses production identifiers.
3. Provision Worker bindings and secrets securely. Do not paste credentials into chat or the repository.
4. Run a staged two-account journey: sign in, verify email, opt in, receive a scheduled alert, opt out, and confirm no cross-account leakage.
5. Register and observe the schedule before enabling enrolment.
6. Approve the exact production flags, schedule and deployment, then verify real delivery after activation.

## Next steps

1. Decide whether to draft a release-pin change so the six Investment series appear on the live page: a new pinned SHA, a new confirmation text and its own approval. Not started. Such a deploy would also replace the baked `data.json`.
2. Record the re-run's number and step summary if available, and read the health endpoint again after the re-run.
3. Read the deploy workflow's later runs and the non-Simplicity workflow results after `ca948d2` (owner-supplied from the Actions tab, or a connector that exposes workflow runs).
4. Inspect the Account panel fully while signed in and record that no friends or email-alert section appears with the flags false.
5. Choose a fix for the 429 bursts (pace or batch, raise limits, or forward the client IP) after confirming the watchlist size and whether the forwarded request carries a client IP.
6. Confirm that the panel reads `/data.json`, and find out why monitor-message commits fall outside the cron window.
7. Retire the stale production migration workflow separately.
8. Read the job logs if `verify` or the capacity-full tests are relied on.
9. Decide separately on staging and the two-account acceptance test; each needs its own approval.
