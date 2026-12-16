# Account-scoped price alerts: design proposal

Status: proposal only. Nothing in the "Proposed design" or "Phased plan" sections exists unless it is listed under "Existing building blocks" or "Runtime findings". Drafted 2026-12-17 NZDT against main at `491eae4`; runtime and module files were read from main later the same day (see the provenance note under "Runtime findings"). No code, migration, flag, secret or notification change is made or authorised by this document.

## Purpose and decisions

Signed-in account watchlist targets should be able to produce price alerts. Owner decisions recorded 2026-12-17 NZDT:

- Email first.
- Friends may be recipients, so the design must be multi-account.
- WhatsApp is an optional per-account enrolment, added after the email path works.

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

Provenance: read from main through the connector. Runtime and deploy files: `worker/src/account-runtime.mjs` (blob `fb4c001`), `worker/src/account-friends-runtime.mjs` (blob `adaaea3`) and `.github/workflows/deploy-app.yml` (blob `5bf0cfc`). Modules: `account-alert-store.mjs` (blob `257ad39`), `account-email-dispatcher.mjs` (blob `69faa5a`), `account-email-outbox.mjs` (blob `a272119`) and `account-gmail-friends-dispatcher.mjs` (blob `ad3e56d`). The directory listings reported the ref as `855b7d3`, so main had moved past `491eae4` by then. These are repository files, not the deployed Worker. The `worker/test` directory was listed but no test file was read or run, and no CI result was read.

### Composition and activation

- **Composed for email.** The runtime loads the friends service only when `ACCOUNTS_ENABLED` and `FRIENDS_ALERTS_ENABLED` are both `'true'`. When on, it composes the Gmail SMTP transport and verification service, the D1 alert store as the event producer, an Alpaca one-minute-bar observation source (SIP feed, bars 15 to 60 minutes old), a Gmail dispatcher and a retention cleanup. Routes `/api/v1/alert-destination/email`, `/api/v1/alert-destination/email/verify` and `/api/v1/alert-consent/email` return 503 unless the service is ready.
- **Bindings the runtime needs.** Beyond the flags: `GMAIL_USER`, `GMAIL_APP_PASSWORD`, `ALPACA_KEY` and `ALPACA_SECRET` bindings, a D1 schema with the friends tables and delivery columns, `ACCOUNT_LIMIT`, `APP_ORIGIN` and `GOOGLE_CLIENT_ID`. If any check fails the runtime falls back to the disabled state.
- **A schedule is required.** The `scheduled` handler runs only when `FRIENDS_SCHEDULE_ENABLED` is `'true'` and the market source is configured, and something must trigger it. The deploy workflow on main (pinned to `ef74f96`, confirmation text `... ALERTS-OFF SIMPLICITY-READ-ONLY PUBLIC-FUND-API`) sets all three friends flags to `'false'` and `crons` to an empty list, and does not set provider secrets.
- **Cadence.** Each run requests bars no older than 60 minutes and no newer than 15 minutes, starting from the last observed time. A cron that runs less often than about hourly would leave gaps that are never evaluated. No cadence is decided.
- **Deployed state.** The deploy workflow's own summary text and its checks are consistent with alerts off, but whether the production Worker currently has these bindings or secrets was not inspected.

### Event and delivery behaviour

- **Email only.** The schedule query selects accounts with `alerts_enabled=1`, `email_enabled=1` and an enabled, verified email destination on provider `shared-smtp`. Events are turned into deliveries with `channel='email'` only, and the outbox and dispatcher are written for that channel. A `whatsapp_enabled` column exists on watchlist entries, but nothing in the files read sends on it. A WhatsApp channel would need its own delivery rows, outbox adapter and dispatcher.
- **Events.** An event is created when the bar low is at or below 1.05 x the target: kind `target` at or below the target, otherwise `near`. Monitors re-arm after a close above 1.02 x the target (target) or 1.07 x the target (near). Account state is revision-checked, so a changed target or consent produces a new monitor revision and cancels pending deliveries.
- **Dispatch.** Each run claims up to 10 deliveries. Eligibility is rechecked at claim and again at send start: the event must be 15 minutes to 2 hours old, consent and destination revision must still match, and the destination must be verified and enabled. A delivery gets at most 3 attempts. `accepted` and `outcome_unknown` are not replayed, and a lease that expires after a send began becomes `outcome_unknown`.
- **Send budgets.** The Gmail friends dispatcher sets 50 emails a day and 5 a minute globally, 10 a day per user and per destination, and a 30 second cooldown. A send blocked by budget is deferred 60 seconds.
- **Email content.** The subject is `[Stock Watch] Price alert`. The body gives the symbol, whether the target was reached or the price is near it, the observed low and the target in `$`, the UTC observation time, a link to the app, and a delayed-data disclaimer.
- **Capacity.** `ACCOUNT_EMAIL_SYMBOL_LIMIT` is 20 and is enforced when a user turns on email consent: a new symbol is refused if 20 distinct symbols already have email enabled. The schedule has its own `maxSymbols` of 20 and returns status `capacity` without evaluating anything if more than 20 eligible symbols are found. Because the consent check counts all email-enabled symbols, that branch should not be reachable through normal use. It is a backstop.
- **Stale comments.** Header comments in the alert store, the email dispatcher and the Gmail friends dispatcher say "candidate only" or "never imported by production", but the friends runtime imports all three. This is a documentation inconsistency, not a behaviour finding.

## Proposed design

### Channel model

- Email is the default account channel and covers both `near` and `target` events.
- WhatsApp is a separate per-account destination with its own verification, and a separate per-symbol opt-in (the existing per-target `whatsapp_enabled` flag is the natural home). It sends `target` events only, matching legacy behaviour. This is a proposal to confirm.
- No automatic fallback between channels and no use of the legacy global recipient for any account send.

### WhatsApp enrolment (proposed)

1. The signed-in user supplies a number in the account panel. The server derives the account from the session, never from client input.
2. The service sends a one-time challenge to that number through the chosen provider. The user enters the code. Only the verification service sets the verified state; a number or binding change clears verification and disables the destination.
3. The provider key or binding is stored server-side as an opaque reference. It is never returned to the client, logged or written to public files.
4. The user then opts symbols in. Opting out remains possible when verification is lost.

### Delivery rules (carry over from existing design)

- Immediately before sending, recheck the current target and revision, event age (two hours maximum), consent, destination verification and revision, provider availability and budgets.
- Do not replay `accepted` or `outcome_unknown` deliveries automatically. Acceptance is not delivery proof, and no exactly-once guarantee is made.
- Keep private destinations and queues out of `site/data.json` and repository state.

### Limits to decide

- The shared 20 distinct symbol limit counts across all accounts and is enforced at consent time. If friends join, decide whether to raise it and what provider budgets apply for email and WhatsApp. The schedule's own `maxSymbols` of 20 would need to change with it, since it stops the whole run if exceeded.
- Schedule cadence: the 60 minute bar window means the cron must run at least about hourly; choose a cadence and the Worker cron cost accordingly.
- Market data: delayed bars (15 to 60 minutes) are not executable quotes. The Worker needs its own provider credentials, separate from the GitHub Actions monitor secrets.

## Provider notes for WhatsApp (secondary sources, not verified against provider terms)

| Option | Notes |
|---|---|
| CallMeBot (current legacy provider) | Each recipient messages a bot to obtain their own API key, which is tied to their number. The provider describes the free API as for personal use only, and says the bot can be full. Keys can be recovered by messaging the bot. See https://www.callmebot.com/blog/free-api-whatsapp-messages/ and https://www.callmebot.com/faq/. |
| Meta WhatsApp Cloud API | Needs a Meta business account and a phone number not already registered to WhatsApp. Business-initiated messages need approved templates and are billed per delivered message by category and recipient country. Pricing changed during 2025 and 2026, so rates must be re-read from Meta before relying on any figure. |

Provider choice is deferred until the email path works. A provider swap may require destination re-verification; targets and preferences stay provider-independent.

## Phased plan (each phase needs its own approval)

1. Done as read-only steps on 2026-12-17: runtime composition and the alert store, dispatcher and outbox modules are recorded above. Still to do: read the test contents and the latest CI results for the pinned release and for main, and record them with the commit they apply to.
2. Close the remaining email gates from `docs/friends-alerts-status.md`: staging resources, Worker secrets and bindings, a staged two-account journey, schedule registration (a cron trigger with a chosen cadence), then explicit approval of exact production flags and deployment.
3. Verify real email delivery after activation, using an approved single test only.
4. Design and review the WhatsApp adapter, verification challenge and consent UI. Choose the provider.
5. Stage and test WhatsApp separately, then approve and enable it per environment.
6. Decide whether the legacy `config/targets.json` monitor is retired or kept for the owner.

## Open questions

- Does the production Worker have the Gmail and Alpaca bindings, and is the app cron still empty? The repository's deploy workflow sets neither, so this must be read from the deployed configuration or reported by the owner.
- Do the tests pass on the commit that would be deployed? Test contents and CI results were not read.
- What cron cadence, and is a Worker cron acceptable for the cost and limits of the current plan?
- Are friends invited to a limited number of accounts, and what shared budget applies?
- Which WhatsApp provider, and who pays for it?
- Should WhatsApp near alerts stay email-only?
- Retention policy for account events and outbox history is undefined here.

## Boundaries

This proposal makes no deployment, migration, flag, secret, provider-registration or notification action. Keep personal balances, positions, credentials and notification destinations out of this public repository.
