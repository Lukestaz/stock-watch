# Account-scoped price alerts: design proposal

Status: proposal only. Nothing in the "Proposed design" or "Phased plan" sections exists unless it is listed under "Existing building blocks" or "Runtime findings". Drafted 2026-12-17 NZDT against main at `491eae4`; runtime files were read from main later the same day (see the provenance note under "Runtime findings"). No code, migration, flag, secret or notification change is made or authorised by this document.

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

Provenance: `worker/src/account-runtime.mjs` (blob `fb4c001`), `worker/src/account-friends-runtime.mjs` (blob `adaaea3`) and `.github/workflows/deploy-app.yml` (blob `5bf0cfc`), read from main through the connector. The directory listing used for the file names reported the ref as `855b7d3`, so main had moved past `491eae4` by then. These are repository files, not the deployed Worker. The internals of the alert store, dispatcher, outbox and formatter modules, and their tests, were not read.

- **Composed for email.** The runtime loads the friends service only when `ACCOUNTS_ENABLED` and `FRIENDS_ALERTS_ENABLED` are both `'true'`. When on, it composes the Gmail SMTP transport and verification service, the D1 alert store as the event producer, an Alpaca one-minute-bar observation source (SIP feed, bars 15 to 60 minutes old), a Gmail dispatcher (`account-gmail-friends-dispatcher.mjs`) and a retention cleanup. Routes `/api/v1/alert-destination/email`, `/api/v1/alert-destination/email/verify` and `/api/v1/alert-consent/email` return 503 unless the service is ready.
- **Bindings the runtime needs.** Beyond the flags: `GMAIL_USER`, `GMAIL_APP_PASSWORD`, `ALPACA_KEY` and `ALPACA_SECRET` bindings, a D1 schema with the friends tables and delivery columns, `ACCOUNT_LIMIT`, `APP_ORIGIN` and `GOOGLE_CLIENT_ID`. If any check fails the runtime falls back to the disabled state.
- **A schedule is required.** The `scheduled` handler runs only when `FRIENDS_SCHEDULE_ENABLED` is `'true'` and the market source is configured, and something must trigger it. The deploy workflow on main (pinned to `ef74f96`, confirmation text `... ALERTS-OFF SIMPLICITY-READ-ONLY PUBLIC-FUND-API`) sets all three friends flags to `'false'` and `crons` to an empty list, and does not set provider secrets.
- **Email only.** The schedule query selects accounts with `alerts_enabled=1`, `email_enabled=1` and an enabled, verified email destination on provider `shared-smtp`. The runtime files read contain no WhatsApp path.
- **Capacity behaviour.** `maxSymbols` is 20. If more than 20 distinct enrolled symbols exist, the run returns status `capacity` and evaluates no symbols at all, not just the extra ones.
- **Deployed state.** The deploy workflow's own summary text and its checks are consistent with alerts off, but whether the production Worker currently has these bindings or secrets was not inspected.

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

- The shared 20 distinct symbol limit counts across all accounts, and the current schedule evaluates nothing when it is exceeded. If friends join, decide whether to raise it, degrade gracefully (for example evaluate the first 20 and report the rest), and what provider budgets apply for email and WhatsApp.
- Market data: delayed bars (15 to 60 minutes) are not executable quotes. The Worker needs its own provider credentials, separate from the GitHub Actions monitor secrets.

## Provider notes for WhatsApp (secondary sources, not verified against provider terms)

| Option | Notes |
|---|---|
| CallMeBot (current legacy provider) | Each recipient messages a bot to obtain their own API key, which is tied to their number. The provider describes the free API as for personal use only, and says the bot can be full. Keys can be recovered by messaging the bot. See https://www.callmebot.com/blog/free-api-whatsapp-messages/ and https://www.callmebot.com/faq/. |
| Meta WhatsApp Cloud API | Needs a Meta business account and a phone number not already registered to WhatsApp. Business-initiated messages need approved templates and are billed per delivered message by category and recipient country. Pricing changed during 2025 and 2026, so rates must be re-read from Meta before relying on any figure. |

Provider choice is deferred until the email path works. A provider swap may require destination re-verification; targets and preferences stay provider-independent.

## Phased plan (each phase needs its own approval)

1. Done as a read-only step on 2026-12-17: the runtime composition is recorded above. Still to read: the alert store, dispatcher, outbox and formatter modules and their tests.
2. Close the remaining email gates from `docs/friends-alerts-status.md`: staging resources, Worker secrets and bindings, a staged two-account journey, schedule registration (a cron trigger), then explicit approval of exact production flags and deployment.
3. Verify real email delivery after activation, using an approved single test only.
4. Design and review the WhatsApp adapter, verification challenge and consent UI. Choose the provider.
5. Stage and test WhatsApp separately, then approve and enable it per environment.
6. Decide whether the legacy `config/targets.json` monitor is retired or kept for the owner.

## Open questions

- Does the production Worker have the Gmail and Alpaca bindings, and is the app cron still empty? The repository's deploy workflow sets neither, so this must be read from the deployed configuration or reported by the owner.
- Are friends invited to a limited number of accounts, and what shared budget applies?
- Which WhatsApp provider, and who pays for it?
- Should WhatsApp near alerts stay email-only?
- Retention policy for account events and outbox history is undefined.

## Boundaries

This proposal makes no deployment, migration, flag, secret, provider-registration or notification action. Keep personal balances, positions, credentials and notification destinations out of this public repository.
