# Friends email alerts: current status

Checkpoint: 2026-12-01 NZDT (previous checkpoint 2026-11-27). Main was at `ac90f59` when this was written. This is a repository handover, not proof of production health. Verify the branch, commit and latest checks before relying on it.

## Revisions

- PR #7 (`feat/friends-alerts-integration` into `main`) was squash-merged into main as `ca948d2` (`ca948d28e35064861addcfec177d2284c17a870b`). It is no longer a draft. Its last head read before the merge was `d88b3c6`, a docs-only commit after the last friends code head `38291b8`. Earlier history, as recorded before the merge: branch created from main `8b326d2`, main merged into it on 2026-11-26 with no conflict (head `a5f3dbb`), and PR #8 (Simplicity CloudFront feeds) had already been squash-merged as `30aa076`. I did not diff `38291b8` against `a5f3dbb`, so the absence of friends code changes in that main merge is inferred.
- PR #9 was squash-merged as `e51f82d`. It added the manual workflow "Deploy Stock Watch app", pinned to `ca948d2` and requiring the confirmation text `DEPLOY stock-watch-app ca948d2 ALERTS-OFF`.
- PR #10 was squash-merged as `ffe9ec7`. It changes only the post-deploy verification in that workflow: a bare `GET /api/v1/watchlist` must return 403, and the same request with `Sec-Fetch-Site: same-origin` must return 401.
- PR #11 was squash-merged as `ac90f59`. It is the docs update that first recorded the merges and the flags-off deploy.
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
| The browser-job pointer on `ci-results` names commit `51e99d3` on main (run 43551507860, number 7, 2026-11-14, success, 40 of 40 passed). It predates `ca948d2`, so no browser-job result for `ca948d2` is recorded there. | `simplicity-browser/latest.json` on `ci-results`, read through the connector on 2026-12-01. |
| No `ci-results` record was read for `e51f82d`, `ffe9ec7` or `ac90f59`. Per `docs/automation-outcomes.md` the publishers cover Simplicity jobs only, so the deploy workflow's results are not published there, and a missing record is not evidence of success or failure. | `docs/automation-outcomes.md` and the `ci-results` pointers above. |
| In the `adapter` job at `38291b8`, the six new tests in `account-capacity-feedback.test.mjs` (numbered 101 to 106) and the five new diagnosis tests in `account-symbol-capacity.test.mjs` (numbered 255 to 259) reported `ok`. | Log output pasted by the repository owner on 2026-11-26 and searched by me. TAP summary totals were not found, so totals are not recorded. The equivalent logs at `a5f3dbb` and `d88b3c6` were not read. |
| `verify` belongs to "Simplicity feed diagnostics". Its failures at `38291b8` were all feed 404s and do not exercise friends code (inferred from the step name and output). It passes at `a5f3dbb` and `d88b3c6`, and the `ca948d2` verification record above shows all 16 feeds at HTTP 200. That PR #8's CloudFront fix is the reason is an inference, because the logs were not read. | Owner-supplied step output on 2026-11-26, GitHub check runs and the `ci-results` record, as above. |
| The flags-off deploy run of "Deploy Stock Watch app" for `ca948d2` ended red. Its earlier assertions passed: health, four assets, and three friends routes returning 503. It failed at the last one: a bare Node `fetch` to `/api/v1/watchlist` received 403 where the script expected 401. | Run result and failure output reported by the repository owner. No run ID was recorded, and none is claimed here. |
| The 403 comes from the router's origin check, which refuses an account-path GET that has no `Origin` header and no `Sec-Fetch-Site: same-origin`. That code is unchanged by PR #7. A same-origin request is expected to reach authentication and return 401 when signed out; that part is inferred from the code and has not been observed. | Reading `worker/src/account-app.mjs`. |
| Production `/api/health` reported build `ca948d28e35064861addcfec177d2284c17a870b`, mode `account-preview`, and database bound and ready. | Response pasted by the repository owner. The time of the fetch was not recorded. |
| The deploy workflow's generated configuration sets `FRIENDS_ALERTS_ENABLED`, `FRIENDS_ENROLLMENT_ENABLED` and `FRIENDS_SCHEDULE_ENABLED` to `'false'` and `crons` to `[]`. The run made no migration, no provider-secret change and no email send. | Workflow file at `ca948d2`, read through the connector. This shows configuration, not the deployed bindings, which were not inspected. |
| The corrected assertions in PR #10 have not run against the real Worker. Only a local Node 20 mock of the router rule was run, not Node 22. | My own local test. |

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
| CI-tested | The Simplicity verification job passed on main at `ca948d2` (run 45910733530, per `ci-results`). At the last PR head read (`d88b3c6`): 19 checks completed, none failed. No result was read for the browser job on `ca948d2`, or for `e51f82d`, `ffe9ec7` and `ac90f59`. The capacity-full tests are evidenced as `ok` only by the owner-supplied `adapter` log at `38291b8`. |
| Merged | Yes. PR #7 as `ca948d2`, PR #9 as `e51f82d`, PR #10 as `ffe9ec7`, PR #11 as `ac90f59`. |
| Deployed | `ca948d2` with all friends flags false and no cron, per the owner-supplied health response and the workflow configuration. |
| Verified | Partly. Health, four assets and three 503 routes passed in the deploy run. The run ended red on its last assertion, which was wrong and is corrected on main but not yet re-run. The signed-out browser sign-in is unchecked. |
| Enabled | No. Verification, enrolment and schedule flags are false and the app cron is empty, as far as the configuration and health response show. |

## Unknown

- Cloudflare-side secrets and bindings were not inspected. The flags-false state rests on the workflow configuration and the health response.
- Whether the corrected PR #10 assertions pass on the real Worker. That needs a deploy re-run, which is optional and needs its own approval.
- Workflow results on main for the browser job at `ca948d2` and for the later merges `e51f82d`, `ffe9ec7` and `ac90f59`. The `ci-results` pointers do not cover them, and the connector cannot list workflow runs.
- Whether the signed-out site shows the normal sign-in prompt in a real browser.
- Whether production's own Simplicity refresh was affected by the feed problem, and whether it is healthy now.
- Real delivery, quota behaviour and entitlement limits for Gmail and the market-data provider.

## Decisions recorded

- Migration filenames follow the production ledger. Do not renumber applied migrations.
- The friends layer stays off unless `ACCOUNTS_ENABLED` and `FRIENDS_ALERTS_ENABLED` are exactly `'true'`. Scheduling and enrolment need their own flags.
- Email is the only account channel. WhatsApp account delivery is not available.
- A failing check is not weakened or skipped to obtain a pass. The wrong 401 assertion was corrected to match the router's documented behaviour, with the same-origin 401 case kept.
- The capacity message must not imply an account's own count, because the limit counts distinct symbols across all accounts.
- The deploy so far was validation bootstrap, not alert activation.

## PR #4 worker documents

These 14 files were copied verbatim from PR #4 (`feature/multi-user-alerts` at `06cd935`) into `worker/`. Ten other PR #4 documents were already present with matching blob SHAs. The copied files describe PR #4 as it was written, including earlier states. Where they conflict with this document, this document governs.

`ACCOUNT_ALERT_PRODUCER.md`, `ACCOUNT_EMAIL_DISPATCH.md`, `ALERT_DESTINATION_API.md`, `ALERT_DESTINATION_INTEGRATION.md`, `ALERT_DESTINATION_STORE.md`, `BUDGETED_VERIFICATION.md`, `FRIENDS_FLOW_INTEGRATION.md`, `FRIENDS_RUNTIME.md`, `FRIENDS_UI_RELEASE.md`, `GMAIL_VERIFICATION_SERVICE.md`, `MULTI_USER_ALERTS.md`, `SYMBOL_CAPACITY.md`, `VERIFICATION_MAIL.md`, `VERIFICATION_PREVIEW.md`.

## Known gaps

- Capacity-full feedback passes its tests in local SQLite and fake DOM conditions. It has not been exercised against real D1 or in a real browser. The diagnosis runs after a failed write, so a slot freed in between can produce the generic conflict message instead.
- `SYMBOL_CAPACITY.md` (copied from PR #4) still describes capacity refusals as generic conflicts. Capacity-full feedback supersedes that. Other copied documents describe earlier states as unwired; `FRIENDS_RUNTIME.md` and `FRIENDS_UI_RELEASE.md` describe the wired default-off state.
- `migrate-production-friends-schema.yml` on main asserts a baseline of only migrations `0001` to `0004` and pins an old revision. Production already has all 11, so its preflight would fail. It is stale and should be retired in a separate change.
- The deploy workflow is pinned to `ca948d2` and its confirmation text. Automatic app deployment is paused pending a reviewed release policy.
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

1. Read main's workflow results for the later merges: owner-supplied from the Actions tab, or through a connector that exposes workflow runs. The `ci-results` pointers cover only Simplicity jobs.
2. Decide whether to re-run the deploy workflow with the same confirmation to get a green record. It redeploys the identical pinned build and needs its own approval.
3. Do the signed-out browser check and record the result.
4. Retire the stale production migration workflow separately.
5. Read the job logs if `verify` or the capacity-full tests are relied on.
6. Decide separately on staging and the two-account acceptance test; each needs its own approval.
