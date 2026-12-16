# Account-scoped price alerts: design proposal

Status: proposal only, with owner decisions on schedule, limits, sender, WhatsApp provider and plan recorded below. Nothing in the "Proposed design" or "Phased plan" sections exists unless it is listed under "Existing building blocks" or "Runtime findings". Drafted 2026-12-17 NZDT against main at `491eae4`; runtime, module and test files were read from main later the same day (see the provenance note under "Runtime findings"). No code, migration, flag, secret, cron registration or notification change is made or authorised by this document. Accepting a decision here is not approval to implement or activate it.

## Purpose and decisions

Signed-in account watchlist targets should be able to produce price alerts. Owner decisions recorded 2026-12-17 NZDT:

- Email first.
- Friends may be recipients, so the design must be multi-account.
- WhatsApp is an optional per-account enrolment, added after the email path works.
- Schedule, limits, sender, WhatsApp provider, credential storage and plan: see "Accepted decisions" below.

## Trigger and observed facts

- The owner reported receiving WhatsApp alerts for LUNR and FLY but none for NVDA on 2026-12-17. This is owner-reported. The events behind those messages were not in the committed `state/monitor.json` at `491eae4` (its last commit was 2026-12-16T06:29:18Z), so they were not checked.
- `config/targets.json` at `491eae4` lists only LUNR, FLY, RKLB and SPCX. `scripts/monitor.py` loops over those symbols only, so the legacy monitor never evaluates NVDA. Source: file reads through the connector, 2026-12-17.
- `README.md`: account watchlist edits do not enrol scheduled alerts; the legacy monitor uses `config/targets.json` and its configured destinations separately.
- Legacy WhatsApp (`scripts/notifications.py`) uses CallMeBot with one phone number and one API key from environment secrets. Legacy events set WhatsApp to `pending` only for kind `target`; kind `near` is email-only (`scripts/monitor.py`, and `skipped` entries in `state/monitor.json`). Acceptance by the gateway is not delivery proof.

## Existing building blocks

Per `docs/friends-alerts-status.md` (checkpoint 2026-12-08, written when main was at `3a6d379`), merged and deployed with all friends flags false and no app cron:

- Email destination registration and one-time verification, per-stock email opt-in and opt-out with revision checks, an enrolment gate, and a 20 distinct symbol email-alert limit shared across all accounts.
- Alert evaluation from delayed one-minute bars, an account-scoped outbox with leases, final eligibility rechecks and recorded outcomes, and a Gmail SMTP transport.
- A scheduled handler and delayed market source behind default-off flags, and an account-panel UI that mounts only when `/api/health` reports `friendsAlerts.verificationReady === true`.
- Alert rules matching the legacy monitor: target means low <= target, near means target < low <= 1.05 x target, and re-arming on closes above 1.02 x target (target) and 1.07 x target (near) (`scripts/alert_rules.py`, `worker/ACCOUNT_ALERT_PRODUCER.md`).

`worker/ACCOUNT_ALERT_PRODUCER.md` (copied from PR #4) says there is no dispatcher, formatter, quota reservation or SMTP price-alert sender. That text describes an earlier state. The status document states that it governs where the copied documents conflict with it, and the runtime read below agrees with the status document on composition.

Per `worker/MULTI_USER_ALERTS.md`: WhatsApp account delivery is unavailable until a supported per-recipient binding or shared application provider exists; legacy global recipient settings must not be a fallback for account sends; destinations start unverified and disabled; provider credentials never go in user records, responses, logs or public snapshots.

The status document's decisions also record: email is the only account channel today, and the flags default off.

## Runtime findings (read 2026-12-17)

Provenance: read from main through the connector. Runtime and deploy files: `worker/src/account-runtime.mjs` (blob `fb4c001`), `worker/src/account-friends-runtime.mjs` (blob `adaaea3`) and `.github/workflows/deploy-app.yml` (blob `5bf0cfc`). Modules: `account-alert-store.mjs` (blob `257ad39`), `account-email-dispatcher.mjs` (blob `69faa5a`), `account-email-outbox.mjs` (blob `a272119`) and `account-gmail-friends-dispatcher.mjs` (blob `ad3e56d`). Tests: `worker/test/account-friends-schedule.test.mjs` (blob `877b72e`) and `worker/test/account-email-dispatch.test.mjs` (blob `11be9f5`). The directory listings reported the ref as `855b7d3` for source files and `921ec97` for workflows, so main had moved past `491eae4` by then. These are repository files, not the deployed Worker. No test was run by the assistant.

### Composition and activation

- **Composed for email.** The runtime loads the friends service only when `ACCOUNTS_ENABLED` and `FRIENDS_ALERTS_ENABLED` are both `'true'`. When on, it composes the Gmail SMTP transport and verification service, the D1 alert store as the event producer, an Alpaca one-minute-bar observation source (SIP feed, bars 15 to 60 minutes old), a Gmail dispatcher and a retention cleanup. Routes `/api/v1/alert-destination/email`, `/api/v1/alert-destination/email/verify` and `/api/v1/alert-consent/email` return 503 unless the service is ready.
- **Bindings the runtime needs.** Beyond the flags: `GMAIL_USER`, `GMAIL_APP_PASSWORD`, `ALPACA_KEY` and `ALPACA_SECRET` bindings, a D1 schema with the friends tables and delivery columns, `ACCOUNT_LIMIT`, `APP_ORIGIN` and `GOOGLE_CLIENT_ID`. If any check fails the runtime falls back to the disabled state.
- **A schedule is required.** The `scheduled` handler runs only when `FRIENDS_SCHEDULE_ENABLED` is `'true'` and the market source is configured, and something must trigger it. The deploy workflow on main (pinned to `ef74f96`, confirmation text `... ALERTS-OFF SIMPLICITY-READ-ONLY PUBLIC-FUND-API`) sets all three friends flags to `'false'` and `crons` to an empty list, and does not set provider secrets.
- **Bar window.** Each run requests bars observed between 60 and 15 minutes ago, starting from the last observed time, and the producer ignores bars outside that age range. A bar is therefore evaluable for 45 minutes. Runs more than 45 minutes apart leave bars that are never evaluated; a gap-free schedule needs an interval of 45 minutes or less. (An earlier draft of this document said about hourly; that was wrong.)
- **Deployed state.** The deploy workflow's own summary text and its checks are consistent with alerts off, but whether the production Worker currently has these bindings or secrets was not inspected.

### Event and delivery behaviour

- **Email only.** The schedule query selects accounts with `alerts_enabled=1`, `email_enabled=1` and an enabled, verified email destination on provider `shared-smtp`. Events are turned into deliveries with `channel='email'` only, and the outbox and dispatcher are written for that channel. A `whatsapp_enabled` column exists on watchlist entries, but nothing in the files read sends on it. A WhatsApp channel would need its own delivery rows, outbox adapter and dispatcher.
- **Events.** An event is created when the bar low is at or below 1.05 x the target: kind `target` at or below the target, otherwise `near`. Monitors re-arm after a close above 1.02 x the target (target) or 1.07 x the target (near). Account state is revision-checked, so a changed target or consent produces a new monitor revision and cancels pending deliveries.
- **Per-bar work.** The schedule calls the alert store once per new bar, and each call is one batch of several D1 statements. Work per run therefore grows with symbols times new bars.
- **Dispatch.** Each run claims up to 10 deliveries. Eligibility is rechecked at claim and again at send start: the event must be 15 minutes to 2 hours old, consent and destination revision must still match, and the destination must be verified and enabled. A delivery gets at most 3 attempts. `accepted` and `outcome_unknown` are not replayed, and a lease that expires after a send began becomes `outcome_unknown`.
- **Send budgets.** The Gmail friends dispatcher sets 50 emails a day and 5 a minute globally, 10 a day per user and per destination, and a 30 second cooldown. A send blocked by budget is deferred 60 seconds.
- **Email content.** The subject is `[Stock Watch] Price alert`. The body gives the symbol, whether the target was reached or the price is near it, the observed low and the target in `$`, the UTC observation time, a link to the app, and a delayed-data disclaimer.
- **Capacity.** `ACCOUNT_EMAIL_SYMBOL_LIMIT` is 20 and is enforced when a user turns on email consent: a new symbol is refused if 20 distinct symbols already have email enabled. The schedule has its own `maxSymbols` of 20 and returns status `capacity` if more than 20 eligible symbols are found. In that case it evaluates no symbols and also dispatches nothing, so already pending deliveries wait until the condition clears; it only runs retention cleanup (confirmed by a schedule test). Because the consent check counts all email-enabled symbols, that branch should not be reachable through normal use. It is a backstop.
- **Stale comments.** Header comments in the alert store, the email dispatcher and the Gmail friends dispatcher say "candidate only" or "never imported by production", but the friends runtime imports all three. This is a documentation inconsistency, not a behaviour finding.

### Test evidence (files read, not run)

The two test files read exercise the behaviour recorded above against fakes and a local SQLite bridge, not against real D1, Gmail or Alpaca:

- **Schedule and market source.** The disabled source never fetches. The Alpaca source asks for one bounded delayed SIP one-minute window, keeps only valid in-range bars, refuses redirects, and fails closed on provider errors, pagination and oversized responses. The schedule fetches once per symbol, evaluates bars in time order, then dispatches and cleans up. A market failure creates no new events while previously eligible deliveries may still dispatch. The symbol cap runs cleanup without evaluation or dispatch. With flags off the runtime keeps the old site routing and never loads friends code, and a failed friends initialisation leaves the old site working. Missing schema prevents socket setup and enrolment. With real SQL, two subscribed accounts on one symbol produce one fetch, and accounts with changed consent or target revision are excluded.
- **Dispatch.** A disabled dispatcher touches nothing. Two accounts receive distinct addressed alerts and outcomes persist. Concurrent workers cannot send the same delivery twice. Opt-out, a changed destination, or a changed consent revision after claim blocks the send. A claim cannot authorise handoff twice. An expired pre-send lease is reclaimable, and an expired post-handoff lease becomes `outcome_unknown` and is never requeued. A budget-denied account does not block another. Provider exceptions record an unknown outcome without retry, and explicit pre-send failures stop after 3 attempts. A fake SMTP socket to `smtp.gmail.com` shows the concrete protocol sending only to account-bound recipients, and the verification SMTP purpose cannot send price alerts. A failure to record an accepted outcome is not automatically resent.
- **Not covered by the two files read.** The 60 second Alpaca margin, the accepted cron cadence and gap behaviour, per-run CPU and D1 cost, real provider behaviour, and WhatsApp. The other test files were listed but not read.
- **CI status.** PR #22 had no check runs (0 returned), as expected for a docs-only change. The repository has many test workflows, including friends dispatch and complete-flow tests, but their triggers were not read, and no CI result for the latest main commit was retrieved with the available tools. Whether they passed on the commit that would be deployed is unknown.

## Accepted decisions

Accepted by the owner on 2026-12-17 NZDT unless a row says otherwise. Each is a decision about intended configuration or design. None is implemented, registered or enabled, and each still needs its own approval at implementation time.

| Decision | Accepted value | Basis |
|---|---|---|
| Cron cadence | Every 15 minutes on weekdays, in UTC: `*/15 13-21 * * 1-5` | Gap-free needs an interval of 45 minutes or less. 15 minutes gives each bar about three looks, and duplicate events are ignored by the store. Cloudflare crons run in UTC, so the 13 to 21 window is chosen to cover the US open and close in both daylight-saving states. |
| Cron triggers | One | Cloudflare lists 5 Cron Triggers per account on the free plan. |
| Symbol cap | 20 distinct symbols across all accounts for the first activation | Raise only after a staged run measures CPU time, wall time and D1 calls per run. |
| Schedule `maxSymbols` | Kept equal to the consent cap | The schedule stops the whole run if exceeded, so the two values change together. |
| Email budgets | Keep 50 a day and 5 a minute globally, 10 a day per user and per destination | See the Gmail note below. |
| Accounts | Invite-only, about 10 or fewer at first | Five users at the per-user cap would use the whole 50 a day. |
| Email sender | The owner's own Gmail account through the existing `GMAIL_USER` and `GMAIL_APP_PASSWORD` bindings, shared across all accounts for now. Per-user senders may be added if the system scales | The sender's quota covers everything the account sends, including the owner's own mail and verification emails. A dedicated sender account remains an option and needs only a binding change. |
| WhatsApp provider for other users | CallMeBot, with guided enrolment where each user obtains their own key | See the WhatsApp section. The provider describes its free API as for personal use only, which is a stated risk for friends' use. |
| WhatsApp credential storage | Each user's key stored as authenticated ciphertext in a dedicated D1 table, with the master key held as a Worker secret; `provider_binding_ref` holds only an opaque reference | See the credential storage design. Cloudflare Secrets Store is not used because it is one store per account with a small secret count and values cannot be read back. |
| Alpaca feed | Stay on the SIP feed, and add a 60 second margin so requests end 16 minutes before now instead of 15. Delegated to the assistant's judgement by the owner | The free Basic plan can read SIP bars older than 15 minutes. A request ending exactly at the edge can be rejected because of clock differences. The margin shortens each bar's evaluable window from 45 to 44 minutes, which the 15 minute cadence covers. This is a code change for a later release; it is not made here. |
| Cloudflare plan | The account is on the Free plan (owner-reported 2026-12-17; not verified against the account). Measure the job on Free in staging before deciding whether to move to Workers Paid | The owner chose to measure first. See the measurement plan. |

Sources for the basis, retrieved 2026-12-17 and not verified against account settings: Cloudflare Workers limits (https://developers.cloudflare.com/workers/platform/limits/), Cloudflare Secrets Store (https://developers.cloudflare.com/secrets-store/integrations/workers/), Cloudflare D1 data security (https://developers.cloudflare.com/d1/reference/data-security/) and Alpaca market data plans (https://docs.alpaca.markets/us/docs/about-market-data-api).

Notes behind these decisions:

- **Invocation volume.** About 36 runs per weekday, far below the free plan's 100,000 requests a day.
- **Alpaca.** The Basic plan lists 200 historical calls a minute and restricts the latest 15 minutes of SIP data, so one call per symbol per run is well inside the limit. Alpaca staff have described "subscription does not permit querying recent SIP data" errors when requests sit right at the 15 minute edge (https://forum.alpaca.markets/t/historical-data-api/15092). The free IEX feed covers a single exchange, so its minute lows are less suited to target checks.
- **Gmail.** Published personal-account SMTP limits are inconsistent: Google community guidance says 100 a day via SMTP or API (https://support.google.com/mail/thread/316261441/email-sender-guidelines-personal-gmail-accounts-google-workspace-accounts?hl=en), and other sources say 500. A 50 a day alert budget fits under both.

## Free-plan measurement plan (proposed)

Question: does the accepted job fit Cloudflare Free limits at 20 symbols and a 15 minute cadence? The limits listed at https://developers.cloudflare.com/workers/platform/limits/ for Free are 10 ms of CPU per cron invocation, 50 external subrequests and 1,000 subrequests to Cloudflare services per invocation, and 5 Cron Triggers per account. CPU time counts active code execution only; time spent waiting on fetches or D1 does not count. A Worker that exceeds the CPU limit ends with an "exceeded CPU" outcome (error 1102 for requests), and CPU time per invocation is shown in Workers Logs and the Worker's metrics (https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-1xxx-errors/error-1102/).

Hypothesis, not a finding. Each new bar costs one D1 batch call, and after the first run about 15 new bars per symbol arrive per 15 minute run. At 20 symbols that is on the order of 300 D1 calls per run, plus one Alpaca fetch per symbol, one TLS SMTP connection when a send occurs, and dispatch queries. The D1 call count looks inside the 1,000 limit and the external fetch count (20) inside the 50 limit, but whether CPU stays under 10 ms is unknown. The per-call CPU cost has not been measured.

Stages (each needs its own approval, and none is started):

1. **Call-count harness (local, no provider).** In a separate code PR with tests, count fetches, D1 calls and statements per run at 20 symbols with 15 new bars each, using the existing fake fixtures. This gives counts, not CPU.
2. **Staging deployment on Free.** Use the existing staging build helper (`scripts/build-friends-staging.py`, which refuses production identifiers) with separate staging resources: origin, Google client, D1 database, Worker and rate-limit namespace. The staging cron counts toward the account's 5 Cron Triggers. Provider secrets are set by the owner in Cloudflare and are never pasted into chat or the repository.
3. **Staged run.** Two owner-controlled test accounts, at most 20 symbols, targets set so that both quiet runs and event-producing runs occur, and alert emails addressed only to the owner's own test addresses. No friend receives anything. Run through at least five trading days.
4. **Record.** For each run: CPU time, wall time, outcome (including any exceeded-CPU outcome), external subrequests, D1 calls, events and deliveries, and the Alpaca and Gmail responses by category. The dashboard's cron event history is reported to keep only the latest 100 invocations, so results must be copied out regularly.

Proposed acceptance criteria, to be confirmed by the owner before the run: no exceeded-CPU outcome in the observation period, including a deliberately event-heavy day; CPU time comfortably under the 10 ms limit at the highest observed percentile; external subrequests no more than 40 of 50; D1 calls no more than 800 of 1,000. Free-plan D1 daily row and storage limits have not been researched and must be checked before the run.

If the job does not fit, the options are (each needs its own design and approval): (a) reduce D1 work, for example by pre-filtering bars against the active targets so that only bars that can create an event or re-arm a monitor reach the store, which changes the schedule code and needs new tests and a check that no event or re-arm is missed; (b) lower the symbol cap; (c) move to Workers Paid, which the Cloudflare limits page lists with a much higher CPU allowance for sub-hourly crons. Changing the cadence does not reduce per-bar calls, because every bar is still evaluated.

## Not yet decided

- Acceptance criteria for the measurement, and whether to run stage 1 before staging.
- WhatsApp message budgets and rate limits, which depend on CallMeBot's undocumented capacity.
- Whether CallMeBot remains acceptable once friends use it, given its personal-use statement and bot capacity.
- Review of the credential encryption design before any code is written.

## Proposed design

### Channel model

- Email is the default account channel and covers both `near` and `target` events.
- WhatsApp is a separate per-account destination with its own verification, and a separate per-symbol opt-in (the existing per-target `whatsapp_enabled` flag is the natural home). It sends `target` events only, matching legacy behaviour. This is a proposal to confirm.
- No automatic fallback between channels and no use of the legacy global recipient for any account send.

### Guided CallMeBot enrolment (proposed)

CallMeBot's setup, as published by the provider: the user adds the bot's number as a contact, sends the bot a fixed consent phrase from WhatsApp, and receives a reply containing an API key tied to their phone number. The provider says that if no key arrives within about 2 minutes the user should retry after 24 hours, and that the bot can be full. Sources: https://www.callmebot.com/blog/free-api-whatsapp-messages/ and https://www.callmebot.com/?ae_global_templates=setup-whatsapp.

1. The signed-in user opens the WhatsApp panel. The server derives the account from the session, never from client input. The UI states the personal-use and capacity caveats.
2. The panel shows the provider's current setup steps and a pending state, since the bot may be full or slow to reply.
3. The user enters their phone number and the key they received. The key is a secret and is never echoed back to the page.
4. The service sends one verification message to that number containing a one-time code, only as a direct result of the user's own request in the panel. The user enters the code. Only this verification path sets the verified state. Gateway acceptance alone is not proof of ownership.
5. A change of number or key clears verification and disables the destination. The user can remove the destination, which deletes the stored ciphertext.
6. The user then opts symbols in per stock. Opting out remains possible when verification is lost.

### Credential storage design (proposed, not reviewed)

- A dedicated D1 table holds, per destination, ciphertext, nonce and a master key identifier. Watchlist, user and public-snapshot rows hold no key material. `provider_binding_ref` is an opaque reference to the ciphertext row.
- Encryption uses an authenticated cipher such as AES-GCM through the Workers WebCrypto API, with a fresh random nonce per record and the account and destination revision bound in as associated data, so a ciphertext cannot be moved to another account.
- The master key is a Worker secret, separate from the database. A key identifier supports rotation by re-encrypting rows.
- Plaintext keys are decrypted only inside the dispatcher at send time, never returned by any route, logged, or written to events, outbox rows or error categories.
- D1 already encrypts stored data at rest with Cloudflare-managed keys; application-level encryption adds protection against database reads and exports. It does not protect against a compromised Worker, which holds both the ciphertext and the master key.
- Phone numbers are personal data and need the same exclusion from public snapshots and repository state as email addresses.

### Delivery rules (carry over from existing design)

- Immediately before sending, recheck the current target and revision, event age (two hours maximum), consent, destination verification and revision, provider availability and budgets.
- Do not replay `accepted` or `outcome_unknown` deliveries automatically. Acceptance is not delivery proof, and no exactly-once guarantee is made.
- Keep private destinations and queues out of `site/data.json` and repository state.

### Market data

Delayed bars (15 to 60 minutes) are not executable quotes. The Worker needs its own provider credentials, separate from the GitHub Actions monitor secrets.

## Other WhatsApp provider notes (secondary sources, not verified against provider terms)

| Option | Notes |
|---|---|
| Meta WhatsApp Cloud API | Needs a Meta business account and a phone number not already registered to WhatsApp. Business-initiated messages need approved templates and are billed per delivered message by category and recipient country. Pricing changed during 2025 and 2026, so rates must be re-read from Meta before relying on any figure. It remains the fallback if CallMeBot proves unsuitable for friends. |

A provider swap may require destination re-verification; targets and preferences stay provider-independent.

## Phased plan (each phase needs its own approval)

1. Done as read-only steps on 2026-12-17: runtime composition, the alert store, dispatcher and outbox modules, and two test files are recorded above. Still to do: read the remaining test files and the workflow triggers, obtain CI results for the commit that would be deployed, and record them with that commit.
2. Measure on Free in staging as described in the measurement plan, then close the remaining email gates from `docs/friends-alerts-status.md`: staging resources, Worker secrets and bindings (including the owner's Gmail app password), a staged two-account journey, then explicit approval of exact production flags, the accepted cron and deployment. A plan change to Workers Paid is decided from the measurement results.
3. Verify real email delivery after activation, using an approved single test only.
4. Review the credential storage design, then design the WhatsApp adapter, verification message, consent UI and budgets. The Alpaca 60 second margin can ship in an earlier code PR with a test for it.
5. Stage and test WhatsApp separately, including checks that no plaintext key appears in responses, logs or snapshots, then approve and enable it per environment. No message is sent to any friend without that friend's own enrolment request.
6. Decide whether the legacy `config/targets.json` monitor is retired or kept for the owner.

## Open questions

- Does the job fit Free limits in a staged run, and what acceptance criteria apply?
- Does the production Worker have the Gmail and Alpaca bindings, and is the app cron still empty? The repository's deploy workflow sets neither, so this must be read from the deployed configuration or reported by the owner.
- Did the test workflows pass on the commit that would be deployed? Their triggers and results were not read.
- What are Free-plan D1 limits for the staged run?
- Is CallMeBot's free API acceptable for friends, and what capacity and rate limits apply?
- Should WhatsApp near alerts stay email-only?
- Retention policy for account events and outbox history is undefined here.

## Boundaries

This proposal makes no deployment, migration, flag, secret, cron, provider-registration or notification action. The owner has said on 2026-12-17 that the assistant may proceed with documentation updates on this branch without per-draft review; that does not extend to merging, deploying, migrations, flags, secrets, cron registration, notifications or alert activation, which each need their own action-specific approval. Keep personal balances, positions, credentials, phone numbers and notification destinations out of this public repository.
