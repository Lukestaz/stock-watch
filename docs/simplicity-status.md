# Simplicity feature handover

## Current state, 2026-12-29 NZDT

- Live build, read from `/api/health` on 2026-12-29: `e8138d110b6028da0d38d494ddbbfd83600263bf` (PR #49, tracked estimates). Deploy run: https://github.com/Lukestaz/stock-watch/actions/runs/52504554643. That run is marked failed: the deploy step finished, then the new estimates check got a 404 while the previous version was still answering some requests. The route returned 200 on eight of eight requests soon after, and the checks the run skipped passed when run by hand. The workflow now waits before it checks. Previous build: `70feaa4` (PR #47): https://github.com/Lukestaz/stock-watch/actions/runs/52294867377.
- Migration 0011 applied and verified: https://github.com/Lukestaz/stock-watch/actions/runs/52504078490. Recovery point 2026-12-29T10:47:11Z.
- Enabled: the read-only Simplicity page and the public single and bulk fund routes. Details and limits: [simplicity-public-api.md](simplicity-public-api.md).
- Off: fund monitoring and fund alerts. The estimates job also refreshes the feeds of its twelve series, because it reads them through the app. Forward scenarios are not published.
- Live: labelled estimates of unpublished prices for twelve of the sixteen series, through the current day. A GitHub job makes them every two hours, stores them apart from official prices and the page scores them once official prices arrive. The first run stored 24 estimates for 2026-12-24 and 2026-12-29: https://github.com/Lukestaz/stock-watch/actions/runs/52504202525. It was started by hand, so the schedule itself has not been seen to run yet. No estimate has an official price to be scored against yet.
- Checked on the live page on 2026-12-29: twelve series show an estimate, a line for today and the chart strip. NZ Share, NZ Bond, NZ Cash and Defensive show none. Method, accuracy and limits: [simplicity/nowcast-backtest.md](simplicity/nowcast-backtest.md).
- Open: fund identity and freshness policy, redistribution terms, and whether to refresh the other four feeds on a schedule (they can read `stale` or `missing` in the bulk route until someone requests them).

Everything below is dated history.

Updated 2026-11-08 NZDT for PR #5: https://github.com/Lukestaz/stock-watch/pull/5. Source branch: feat/simplicity-fund-monitor. Last verified application checkpoint: b80f918f2e34b8b064802654b87d0f8536d9bee5. The subsequent CI/docs follow-up is not covered by those earlier results until its own checks complete.

Updated 2026-12-08 NZDT (docs only, on `docs/status-3a6d379-deployed`): see the 2026-12-08 section below for the release pin (PR #17, merged as `3805bfe`) and the owner-reported deployment of `3a6d379`, and the section after it for owner-reported live-page and feed-cache observations. The 2026-12-07 section below covers the stale monitor time, the price-request limits and PR #15 (merged as `3a6d379`); its "not deployed" statements are historical. The 2026-12-01 section describes the deployment as restored; statements further down that describe PR #8 or its branch as unmerged are historical.

Updated 2026-11-26 NZDT on branch fix/simplicity-cloudfront-feeds (from main 20529aa, PR #8) for the feed source change described in a later section. That branch is not merged, deployed or enabled. Check results for code head f33b0d5 and docs commit d98bca7 are recorded in that section. Checks for the commit that added this text have not been read. (This was true on 2026-11-26 and is superseded by the 2026-12-01 section.)

## 2026-12-08 release pin and deployment of `3a6d379`

### Observed facts

- PR #17 (`release/pin-3a6d379`, head `a528472`) was squash-merged into main as `3805bfe` on 2026-12-08 NZDT. It changes only `.github/workflows/deploy-app.yml` (12 additions, 5 deletions). It moves the pin and confirmation text from `ca948d2` to `3a6d379257ad7124dc523e8862024c18878cb561`, and adds two post-deploy assertions: the served `/simplicity.js` lists the six added Investment slugs, and `/api/v1/fund?series=simplicity:investment:nz-cash` returns 200 or 503. No checks registered on the PR. Source: connector reads of the commit diff and PR, 2026-12-08.
- The owner reported running "Deploy Stock Watch app" with the confirmation `DEPLOY stock-watch-app 3a6d379 ALERTS-OFF SIMPLICITY-READ-ONLY`. The pasted step summary says: deployed and verified `3a6d379257ad7124dc523e8862024c18878cb561` to stock-watch-app; verification, enrolment and schedule flags false; app cron empty; `SIMPLICITY_READ_ONLY` true; fund route HTTP 200; `simplicity.js` lists the six added Investment series; NZ Cash fund route HTTP 200; no migrations, provider-secret changes or email sends. The pasted predeployment record has `checkedAt` 2026-12-07T22:33:03Z (11:33 NZDT), `previousBuild` `ca948d28e35064861addcfec177d2284c17a870b`, `release` `3a6d379257ad7124dc523e8862024c18878cb561`, mode `account-preview`, database bound and ready. Source: owner-pasted text, 2026-12-08 11:37 NZDT. The run number and logs were not supplied or read.
- An earlier owner paste at 11:36 NZDT carried a step summary naming `ca948d2` without the two new assertions' wording; the owner then corrected it ("my bad") with the `3a6d379` summary above. The earlier paste is not treated as evidence of any deployment.
- The owner reported that the Simplicity page looks good with all the funds. The fund, price and as-of date shown were not supplied.

### Inferences, unresolved questions and limits

- `3a6d379` is probably live. The live `/api/health` build SHA was not independently read, because a fetch of the Worker's health URL failed from the assistant's tool on 2026-12-08.
- The deploy should have replaced the baked `site/data.json`. Whether the page's Monitor run time updated was not checked.
- The six new series show published unit prices only. Fund identity is unverified for all 16 series and freshness is unchecked. Alerts and monitoring stay disabled. The first run of the two new assertions is reported passing, but that comes from the step summary and not from logs.
- The worker code is inferred to be unchanged between `ca948d2` and `3a6d379` (PRs #10 to #16 changed the deploy workflow, docs, `site/simplicity.js` and its spec, plus bot commits). A full diff was not read.

### Deployment and activation state

Merged: yes (`3805bfe`). Deployed and verified: reported by the owner, not independently confirmed. Enabled: the read-only fund route only. Alerts, enrolment, schedule and cron: off.

### Next steps

1. Record the live page's fund, latest price and as-of date for at least two of the new series, and spot-check them against Simplicity's own published prices. (Partly done: owner-reported page values are in the next section; the spot-check against Simplicity's own page is still open.)
2. Read the live build SHA from `/api/health`, or attach the deploy run number.
3. Check whether the page's Monitor run time moved after the deploy.
4. Settle the identity and freshness policy before any alert work.

## 2026-12-08 live-page and feed-cache observations

All values in this section are owner-reported pastes of the live Simplicity page in Stock Watch and of browser Network headers, taken on 2026-12-08 NZDT (NZDT is UTC+13; 2026-12-07 23:24:50 GMT is 12:24:50 NZDT on 2026-12-08). The assistant did not read the live page, the headers or the CSVs itself, and did not read the Simplicity site's download links.

### Observed facts

Live page values (price date is the latest observation shown):

| Series | Price (NZD) | Price date | Retrieved (NZDT) | D1 cache state | Rows |
|---|---|---|---|---|---|
| Investment High Growth | 1.6483 | 3 Dec | not supplied | not supplied | 902 |
| Investment Hedged Global Share, first view | 1.7462 | 3 Dec | 11:39:25 | cached | 904 |
| Investment Hedged Global Share, later view | 1.7228 | 4 Dec | 12:40:01 | cached (as shown) | 905 |
| Investment NZ Bond | 1.1863 | 4 Dec | 12:22:10 | refreshed | 2,175 |
| Investment NZ Cash, first view | 1.1370 | 3 Dec | 11:33:43 | cached | 902 |
| Investment NZ Cash, later view | 1.1371 | 4 Dec | 12:35:12 | refreshed | 903 |

- High Growth showed "Source unverified". Investment NZ Share was reported by the owner as 4 Dec; its price and retrieval time were not supplied. Unhedged Global Share and Hedged Global Bond were not supplied.
- NZ Cash CSV (owner-reported): 1 Dec 1.1367, 2 Dec 1.1368, 3 Dec 1.1370, 4 Dec 1.1371. On the page, 4 Dec is +0.0001 (+0.01%) on 3 Dec.
- Hedged Global Share CSV tail, downloaded at about 12:36:42 NZDT: 1 Dec 1.7419, 2 Dec 1.7435, 3 Dec 1.7462, with no 4 Dec row. The page at 12:40:01 showed 4 Dec 1.7228, which is -0.0234 (-1.34%) on 3 Dec. The owner then reported that a further CSV download showed the 4 Dec row.
- The owner downloaded the CSVs from the public Simplicity site's download links. Request URLs: `https://d1g0vrcwq8cgqg.cloudfront.net/unit-prices/invnzcash.csv` (remote address 65.8.136.127:443) and `https://d1g0vrcwq8cgqg.cloudfront.net/unit-prices/invhedgedglobalshare.csv` (65.8.136.211:443). Both GET requests returned 200.
- Response headers common to the pasted responses: `cache-control: public, max-age=300, s-maxage=3600`; `content-encoding: br`; `content-type: text/csv; charset=utf-8`; `vary: Accept-Encoding`; `via` CloudFront; `x-amz-cf-pop: AKL53-P3`; `x-amzn-requestid` and `x-amzn-trace-id` present. `content-disposition` file names were `invnzcash_fund.csv` and `invhedgedglobalshare_fund.csv`. No `Last-Modified` or `ETag` header appeared.
- Per-response headers:

| File | `date` (GMT) | NZDT | `age` | `x-cache` |
|---|---|---|---|---|
| invnzcash.csv | Mon, 07 Dec 2026 23:24:50 | 12:24:50 | not shown | Miss from cloudfront |
| invhedgedglobalshare.csv, download 1 | Mon, 07 Dec 2026 22:39:25 | 11:39:25 | 3437 | Hit from cloudfront |
| invhedgedglobalshare.csv, download 2 | Mon, 07 Dec 2026 23:40:01 | 12:40:01 | 77 | Hit from cloudfront |

- Code read at `3a6d379` earlier on 2026-12-08: the page's Refresh does not bypass the one-hour D1 retrieval TTL, and the worker stores `fetched_at` but not response headers. After the NZ Cash cache expired (about 12:33:43), the first request at 12:35:12 refetched and showed 4 Dec.

### Inferences, unresolved questions and limits

- The `date` header is when the CDN object was built, and a cache hit keeps that date. The Hedged Global Share copies dated 11:39:25 and 12:40:01 equal the worker's `fetched_at` values, so the worker's fetch and the browser downloads appear to have shared one CDN copy at that edge. This is inferred from matching timestamps.
- For Hedged Global Share, 4 Dec was absent from the CDN copy built at 11:39:25 and present by the copy built at 12:40:01. Publication happened somewhere in that hour; the evidence does not narrow it. For NZ Cash, 4 Dec was present in the copy built at 12:24:50; the worker's 11:33:43 fetch showed 3 Dec, but the worker does not store response headers, so whether the feed lacked 4 Dec then or the fetch received an older CDN copy is unknown.
- The CDN (`s-maxage=3600`) and the D1 TTL (one hour) stack, so the page could lag a published price by up to about two hours. This is an inference from the headers and code, not a measured lag.
- Whether NZ funds publish before global funds is not established. One day of observations on a few series does not show a rule.
- The NZ Cash `Miss` at 12:24:50, when the worker had fetched at 11:33:43, is unexplained. Possible causes (separate cache entry by encoding, eviction, a different edge) were not tested.
- The `x-amzn-*` headers suggest the files are generated by an AWS-hosted service behind CloudFront. This is an inference.
- The Hedged Global Share fall of 1.34% on 4 Dec is the largest move in the visible rows and was not checked. Compare it with Unhedged Global Share and Hedged Global Bond for the same date before treating it as a market move or a data error.
- The file name pattern is consistent with the series mapping but is not independent identity verification. Fund identity stays unverified, publication freshness stays unchecked, and alerts stay disabled for every series. Download time and cache state do not establish publication freshness.

### Proposed work (not implemented)

- Store the response `Date`, `Age`, `x-cache` and any `ETag` or `Last-Modified` with each feed fetch, so first-seen times can be read from the app.
- Record a first-seen time for each price date, so publication timing can be measured over several days.
- Obtain the page values for High Growth, NZ Share, Unhedged Global Share and Hedged Global Bond (retrieval time and cache state), and spot-check prices against Simplicity's own page.
- Decide whether the stacked CDN and D1 cache lifetimes need to appear in the freshness policy before any alert work.

## 2026-12-07 monitor time, price limits and fund list

Superseded in part by the 2026-12-08 section: PR #15 (`3a6d379`) is reported deployed. Statements below that it is not deployed describe the state on 2026-12-07 and early 2026-12-08.

### Observed facts

- PR #14 was squash-merged into main as `c185b91` (docs only). Between `82fd307` and PR #14, main received ten commits, all by github-actions[bot] (ticker catalogue refreshes and "Update price snapshot and alert state"), the last `eb312c3` at 2026-12-06T18:53:13Z. Source: `list_commits` through the connector, 2026-12-07.
- The Simplicity page's "Monitor run" time shown on 2026-12-01 (2026-11-26T22:16:04Z) matches a baked snapshot: the deploy workflow copies `site/` from the pinned commit `ca948d2` into the Worker's assets, `scripts/monitor.py` writes its run time into `site/data.json`, and the last `site/data.json` commit reachable from `ca948d2` is `25e7ac9` at 2026-11-26T22:16:06Z. The monitor workflow keeps committing to main from the repository (Dec 2 to Dec 6). Source: file reads and `list_commits` through the connector, 2026-12-07. Not checked: the `data.json` contents at that commit, and that the page reads `/data.json`.
- Several monitor-message commits fall outside the workflow's cron window (weekdays 13:07 to 21:52 UTC), for example 2026-12-05T03:03:06Z (a Saturday). The reason was not checked.
- Price requests on the deployed app go through `/api/v1/stock` on the app Worker, which forwards to the separate price Worker over a service binding. `ACCOUNT_LIMIT` is not applied on that path. The price Worker's repository configuration sets two 30-requests-per-60-seconds limits (per client and upstream); the page requests one symbol per call. This concerns the dashboard, not the Simplicity fund route, which has its own `ACCOUNT_LIMIT` check. Details are in `docs/friends-alerts-status.md`. Source: file reads through the connector, 2026-12-07; deployed Cloudflare limits were not inspected.
- On main at `c185b91` the Simplicity page's dropdown listed 10 funds: six KiwiSaver and four Investment. The owner reported on 2026-12-07 that no more were showing on the live page, and asked for the other Investment series to be exposed.
- PR #15 (`feat/simplicity-show-all-investment-series`) was squash-merged as `3a6d379` on 2026-12-07. It adds NZ Share, NZ Bond, NZ Cash, Hedged Global Share, Unhedged Global Share and Hedged Global Bond to the Investment dropdown (4 to 10 entries) and updates the browser spec (option count, exact series IDs, absence of Homes and Income, requests for two of the new series). It changes only `site/simplicity.js` (one line) and `tests/dashboard/simplicity.spec.mjs`. On main the dropdown therefore lists 16 funds: six KiwiSaver and ten Investment. The worker catalogue lists eleven Investment identities and `simplicity-feed-health.mjs` maps sixteen feed files; Investment Homes and Income has none and stays out. At the time of that observation the change was not deployed; see the 2026-12-08 section.
- CI evidence for `3a6d379`, read from `ci-results` on 2026-12-08 NZDT (`testedCommit` and `sourceSha` matched `3a6d379`): the Simplicity browser job, run 47799508093 (number 15, attempt 1), passed 42 of 42 (21 in desktop Chromium and 21 in mobile WebKit; zero failed, flaky or skipped). The Simplicity verification job, run 47799507783 (number 43, attempt 1), recorded 2026-12-07T10:23:31Z, passed: Simplicity tests 82 of 82, account tests 299 of 299, UI syntax check, and all 16 feed series at HTTP 200 and parsed with an as-of date of 2026-12-03. The record states `deployed`, `remoteMigrationApplied` and `alertsActivated` all false. Before the merge, the PR head `572f7f6` had seven completed check runs with none failed (logs not read).

### Inferences, unresolved questions and limits

- The deploy workflow was pinned to `ca948d2`, so merging PR #15 did not change production. Showing the six series live needed a separate reviewed release pin (new pinned SHA and confirmation text) and its own approval; that was done in PR #17 (see the 2026-12-08 section). Such a redeploy also replaces the baked `data.json` with a newer one.
- Exposing the series shows published unit prices only. Fund identity stays unverified, publication freshness stays unchecked, and alerts and monitoring stay disabled for every fund. KiwiSaver and Investment keep distinct series IDs.
- As of 2026-12-07 the live Worker had not been observed serving these six series. The CI feed record shows all sixteen files parsing, which is a check from a CI runner and not a response from the deployed Worker. The as-of date of 2026-12-03 is the latest observation, not an expected publication date, so freshness is unchecked.
- The browser tests use synthetic responses, so they show the page's behaviour for these series, not that the live API returns them.

## 2026-12-01 deployment and restoration

### Observed facts

- PR #8 (CloudFront feed sources) was squash-merged into main as `30aa076`, per the friends-alerts status record of main's history. The app was then deployed at `ca948d2` by the manual workflow "Deploy Stock Watch app".
- Simplicity verification run 45910733530 (number 41, attempt 1) on main at `ca948d2`, recorded 2026-11-26T23:25:07Z, passed: 82 of 82 Simplicity tests, 299 of 299 account tests, UI syntax check, and all 16 feed series at HTTP 200 and parsed, with an as-of date of 2026-11-25. The record states deployed, remote migration and alerts activated all false. Source: `simplicity/latest.json` on `ci-results`, read through the connector on 2026-12-01; `sourceSha` and `sourceRef` matched. This ran on a CI runner, not from the deployed Worker.
- After the first flags-off deploy of `ca948d2` (workflow from PR #9), the Simplicity funds page showed "Fund preview is not enabled on this deployment." `site/simplicity.js` shows that message only for an HTTP 404 from `/api/v1/fund`, and `worker/src/simplicity-route.mjs` returns 404 unless `env.SIMPLICITY_READ_ONLY === 'true'`. The first deploy's generated config did not set that var. Source: owner screenshot at 23:00 NZDT on 2026-12-01 and the files above on main. That the missing var was the cause is an inference; the deployed bindings were not read.
- PR #13 was squash-merged as `82fd307`. It adds `SIMPLICITY_READ_ONLY: 'true'` to the deploy workflow's generated vars, changes the confirmation text to `DEPLOY stock-watch-app ca948d2 ALERTS-OFF SIMPLICITY-READ-ONLY`, and adds a post-deploy check that `GET /api/v1/fund?series=simplicity:kiwisaver:high-growth` is not 404 and is 200 or 503. The friends flags stay false, the app cron stays empty, and there is no migration or secret change.
- The owner ran the workflow with the new confirmation text and reported it green, then reported the Simplicity page looks good. Source: owner messages on 2026-12-01 at 23:07 and 23:08 NZDT. The run number, step summary, the fund route's HTTP status, and the fund, price and date shown were not supplied, so the first live feed fetch by the Worker is reported working but not independently evidenced.
- The page's fund dropdown (`site/simplicity.js` on main) listed 10 funds: six KiwiSaver (High Growth, Growth, Balanced, Default, Conservative, Defensive) and four Investment (High Growth, Growth, Balanced, Conservative). The six other Investment series (NZ Share, NZ Bond, NZ Cash, Hedged Global Share, Unhedged Global Share, Hedged Global Bond) were requestable through the API when the flag is on but were not in the dropdown. Investment Homes and Income has no download link and no feed.
- A "Simplicity funds" link appears on the stock dashboard (owner screenshot, 2026-12-01).

### Inferences, unresolved questions and limits

- The deploy workflow's generated config is the source of production vars, so omitting a var can switch a feature off. This was observed once. Any var the live app needs must be in that config.
- Publication freshness remains unchecked, fund identity remains unverified, and alerts and monitoring stay disabled for every fund. The deployed cache keeps a one-hour retrieval TTL, so the first request after expiry fetches the feed.
- The latest observation date shown on the live page was not supplied. The CI run's 2026-11-25 date is not evidence of what the page displayed.
- Showing the six other Investment series was a separate reviewed UI change: PR #15, merged as `3a6d379` (see the 2026-12-07 and 2026-12-08 sections).

## 2026-11-26 feed source change (historical; merged as PR #8)

### Observed facts

- The previous endpoint, https://simplicity.kiwi/api/download_prices?fund_name=..., returned HTTP 404 with an HTML body for all ten configured feeds in the Simplicity feed diagnostics verification job (run number 29 on PR #7, 2026-11-26; log pasted by the repository owner). An earlier attached record dated 2026-11-23 shows nine feeds at HTTP 404 and Investment Balanced with no status (a timeout). Neither is a retrieved CI record on ci-results; both are owner-supplied.
- The owner reports that the fund pages carry restored "Download unit price history" buttons whose links point at https://d1g0vrcwq8cgqg.cloudfront.net/unit-prices/<file>.csv, and supplied the file names in the table below. This is owner-supplied and was not read from the live page by the assistant; the page text retrievable by the assistant does not show link targets.
- On 2026-11-26 between about 22:06 and 22:25 NZDT the assistant requested these URLs through a text retrieval tool. Fifteen of the sixteen loaded; nzshare.csv failed three times through that tool (no status code is available, so this is not evidence of a 404). Actions later read nzshare.csv (see the run summary below). The tool's output limit cut off six long files, and the latest dates it showed for some other series (2026-11-23) are superseded by the Actions summary below.
- For the series where both were retrieved, the opening prices of each new file matched the previous endpoint's response, and later overlapping values matched for High Growth, Default, Defensive and Investment High Growth. This shows continuity of data; it is not identity verification.
- The CSV layout (header Date,Price, DD-MM-YYYY dates, a blank line after each group of six rows) is accepted by the existing parser, which skips blank lines. This is shown by reading the parser and by a new test.
- Check results for PR #8, read through the GitHub connector (check-run data). At code head f33b0d5 (started 2026-11-26 09:42 UTC, 22:42 NZDT): the `verify` job (Simplicity feed diagnostics, run 45794459991, job 139821437813) concluded success in 22 seconds, `alert-regressions` succeeded and `publish-summary` was skipped, as expected for a pull request. After the docs commit d98bca7 (started 09:46 UTC, 22:46 NZDT): `verify` (run 45795072687, job 139823517744) succeeded in about 18 seconds, `alert-regressions` succeeded (run 45795072653) and `publish-summary` was skipped. The head SHA of run 45795072687 was not read; it is attributed to d98bca7 from its start time. The PR reported a clean mergeable state at the earlier head. The job logs were not read by the assistant.
- Run 45795072687 job summary ("Simplicity public-feed snapshots"), pasted by the repository owner and not independently retrieved: all sixteen series returned HTTP 200 and parsed, all with latest observation 2026-11-24 and freshness unchecked. High Growth launch-price sanity checks matched for KiwiSaver and Investment; the other fourteen have no check configured, so for them only parsing succeeded. Test counts have not been seen. Figures are in the table below.

### Series-to-file mapping and run 45795072687 summary (16 series)

| Series | File | Bytes read | Parsed rows | Latest price (2026-11-24) |
|---|---|---|---|---|
| KiwiSaver High Growth | highgrowth.csv | 16020 | 895 | 1.6093 |
| KiwiSaver Growth | growth.csv | 45870 | 2563 | 2.4331 |
| KiwiSaver Balanced | balanced.csv | 45848 | 2563 | 1.944 |
| KiwiSaver Default | default.csv | 22239 | 1244 | 1.2757 |
| KiwiSaver Conservative | conservative.csv | 45878 | 2563 | 1.427 |
| KiwiSaver Defensive | defensive.csv | 16005 | 895 | 1.1571 |
| Investment High Growth | invhighgrowth.csv | 16017 | 895 | 1.6052 |
| Investment Growth | invgrowth.csv | 43140 | 2409 | 2.276 |
| Investment Balanced | invbalanced.csv | 43094 | 2409 | 1.8683 |
| Investment Conservative | invconservative.csv | 43126 | 2409 | 1.3831 |
| Investment NZ Share | nzshare.csv | 38770 | 2167 | 1.6197 |
| Investment NZ Bond | nzbond.csv | 38768 | 2167 | 1.1904 |
| Investment NZ Cash | invnzcash.csv | 16023 | 895 | 1.1359 |
| Investment Hedged Global Share | invhedgedglobalshare.csv | 16047 | 897 | 1.6963 |
| Investment Unhedged Global Share | invunhedgedglobalshare.csv | 16047 | 897 | 1.9471 |
| Investment Hedged Global Bond | invhedgedglobalbond.csv | 16037 | 897 | 1.0691 |

All files are under https://d1g0vrcwq8cgqg.cloudfront.net/unit-prices/. File names are irregular and are mapped explicitly, never derived from fund names. KiwiSaver and Investment series remain distinct identities and price series. Byte, row and price figures are from the owner-supplied summary.

### Decisions in this change

- The fetcher accepts only the exact origin above, a path of the form /unit-prices/<lowercase letters>.csv, and no query string, credentials or fragment. Redirect refusal, the size cap, the timeout and the HTML/JSON rejection are unchanged.
- The old simplicity.kiwi endpoint is no longer accepted. It is recorded here as superseded and is not kept as a silent fallback.
- The feed list has sixteen entries instead of ten, and the feeds diagnostic compares its report count with that list instead of a fixed ten. Adding the six Investment entries makes those series requestable at /api/v1/fund when SIMPLICITY_READ_ONLY is on. Monitoring and alerts stay disabled for all of them.
- The feed evidence entries record downloadStatus as unverified until an Actions run shows otherwise. The earlier 2026-11-07 evidence is not reused for the new URLs, and the entries have not been changed to a passed status on the strength of the check results above.

### Inferences, unresolved questions and limits

- Investment Homes and Income has no download button according to the owner. It has no feed configuration, no URL is guessed, and it stays catalogue-only.
- The new host is a CDN distribution identifier, not a Simplicity-owned name, so it could change. Origin and path validation live in one fetcher constant and one feed list.
- All sixteen files showed 2026-11-24 in Actions, while the assistant's earlier tool reads showed 2026-11-23 for some. The likeliest explanation is later publication; this is not confirmed. No publication schedule is assumed and freshness stays unchecked unless an expected date is supplied.
- Hedged and unhedged global share files have identical byte and row counts (16047 bytes, 897 rows) with different latest prices. This is regarded as formatting, not duplication; the files have not been compared.
- Content hashes were not recorded: the files exceed what the retrieval tool returns and the analysis sandbox has no network access.
- Fund identity is unverified for every series. The 2026 annual reports list 31 March 2026 unit prices, which could be used for an independent check; that has not been done.
- The job logs and test counts have not been seen. The per-series results rely on the owner-pasted summary.

## Outcome and review

Read-only fund ingestion, D1 persistence, a gated API, standalone UI and agent-readable CI reporting are implemented. The page passed synthetic desktop/mobile browser tests at the checkpoint above. PR #5 is open, not merged. No remote migration, preview/production deployment, feature activation or alert delivery was performed as part of this work. Verify current remote state before rollout.

The complete original PR diff against main at 16daf175ab036ca604803dca65761a9e2924cc33 was statically reviewed: 34 files, 1,640 additions, two deletions, 16 commits. No obvious application-code blocker was found; this is not formal approval or proof that all runtime risks are excluded. Findings were branch-only Simplicity CI and outdated handovers. This follow-up extends CI to PR/main and refreshes the handovers; fresh checks are required before closing those findings.

## Implementation map

- worker/src/simplicity-catalogue.mjs: six KiwiSaver and eleven Investment identities; monitoring and alerts remain disabled.
- simplicity-history.mjs and simplicity-fetch.mjs: explicit series identity, validated CSV, bounded downloads and timeout. The fetcher validates the feed origin and path (see the 2026-11-26 section).
- simplicity-feed-health.mjs and simplicity-snapshot.mjs: sixteen download-evidence mappings (ten before 2026-11-26), explicit expected-date freshness assessment and compact snapshots. identityVerified and alertEligible remain false.
- worker/migrations/0005_simplicity.sql: public fetch-state and observation tables. No private positions or account balances. Not applied remotely by this work.
- simplicity-store.mjs: per-date observations, 90-second refresh leases, fenced atomic replacement, one-hour retrieval TTL and 60-second failure backoff. Corrections replace observations; no historical revision audit trail exists.
- simplicity-route.mjs: GET /api/v1/fund?series=..., gated by SIMPLICITY_READ_ONLY='true', origin checks and ACCOUNT_LIMIT. Requires D1; no in-memory/upstream bypass on database failure. Last-successful fallback is explicitly stale and limited to seven days since the last successful check.
- worker/src/account-runtime.mjs: intercepts the fund route; existing account composition otherwise retained.
- site/simplicity.html, simplicity.js and simplicity-view.mjs: read-only grouped fund choices (sixteen on main since `3a6d379`, and on the deployed build per the owner's 2026-12-08 report), price chart and recent observations. A "Simplicity funds" link now appears on the stock dashboard (owner screenshot, 2026-12-01); earlier text said it was not linked. No personal positions or alerts.
- scripts/simplicity-diagnostics.mjs, simplicity-outcomes.mjs and the two Simplicity workflows: verification, public probes, isolated browser tests and readable results. This follow-up adds matching PR/main triggers while restricting repository-writing publishers to trusted main/feature pushes.

## Verified evidence

For b80f918, connector-retrieved results on ci-results establish:

- Verification run 42421256771, number 10, attempt 1: 65/65 Simplicity tests and 95/95 account/runtime tests passed, zero failed/skipped/cancelled; UI syntax passed; all ten feeds returned HTTP 200 and parsed. https://github.com/Lukestaz/stock-watch/actions/runs/42421256771
- Browser run 42421257083, number 2, attempt 1: 24/24 passed, 12 each in desktop Chromium and mobile WebKit, zero failed/flaky/skipped. https://github.com/Lukestaz/stock-watch/actions/runs/42421257083
- GitHub's check-runs API independently confirmed those jobs and both publishers succeeded. The new PR adapter, schema, alert-regressions and broader dashboard browser jobs also reported success for that head; the dashboard PR publisher was skipped.

Account integration fixtures apply all migrations in order, giving local SQLite coexistence coverage. Simplicity fixtures exercise real parsing/snapshot/storage/API paths against file-backed SQLite and fixture HTTP. Neither establishes live Cloudflare D1 compatibility or bindings. Earlier user-pasted logs were historical evidence; the retrieved records above supersede the old statement that no run IDs or browser results were available.

The ten downloaded feeds at that checkpoint are KiwiSaver High Growth, Growth, Balanced, Default, Conservative and Defensive; Investment High Growth, Growth, Balanced and Conservative. At the checkpoint they reported latest observation 2026-11-04. Those results used the earlier simplicity.kiwi endpoint, which has since returned HTTP 404 (see the 2026-11-26 section). Shared High Growth launch-price checks are sanity checks, not independent identity verification.

## Remaining limitations

- Publication freshness is unchecked unless an expected date is explicitly supplied. No provider publication schedule or holiday policy is established; cache TTL does not establish observation freshness.
- Independent feed identity verification is incomplete. Parsing success and a shared launch price cannot enable alerts.
- Investment Homes and Income has no download link (owner-reported 2026-11-26). The six other previously unresolved Investment mappings now have owner-supplied links; the PR #8 verify jobs succeeded with them and the owner-supplied summary shows HTTP 200 for all sixteen (see the 2026-11-26 section), but the logs were not read by the assistant. Catalogue presence is not endpoint verification.
- Live D1 SQL, migration application, cold/warm API reads, durable remote coordination and deployment bindings remain unverified. Do not assume a preview DB is isolated or reuse production silently.
- Personal positions, re-entry rules, persistent fund-alert delivery and scheduled fund monitoring are not implemented. Earlier illustrative thresholds were not adopted.

## Next steps and boundaries

1. Verify fresh CI on the follow-up commit, including read-only PR tests and skipped PR publishers; review mergeability and the current diff before any separate merge approval.
2. Read docs/automation-outcomes.md and docs/simplicity-browser-status.md; always match result branch/commit, rather than accepting an old latest-successful record.
3. Prepare dashboard navigation only as a separate reviewed change. Discover a genuinely non-production D1 target and deployment configuration before proposing preview work.
4. Obtain explicit approval for resolved migration/deployment targets; apply 0005 only to the approved database, deploy approved preview and verify gating, persistence and failures.
5. Resolve independent identity and publication-freshness policy before alert activation. Keep public prices separate from user-scoped financial data.
6. 2026-12-08 update: the dashboard link, production deployment and read-only flag are in place (see the 2026-12-01 section), so items 3 and 4 above are partly overtaken. PR #15 (six more Investment series in the dropdown) is merged as `3a6d379`; the release pin was done in PR #17 (`3805bfe`) and the owner reported the deployment (see the 2026-12-08 section). Still open: record the live page's fund, price and as-of date; read the live build SHA; and keep identity and freshness policy as the gate before any alert work.

The reviewed app deployment workflow is manual and pinned to a separate release; this PR is not deployment approval. No merge, deployment, migration, provider setup or notification action is authorised by the CI/docs follow-up.
