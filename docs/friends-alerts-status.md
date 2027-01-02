# Friends email alerts: current status

Checked 2027-01-02 NZDT. Read `build` in `/api/health` for the live version.

## State

- **Deployed and enabled.** Build `0ec3fbc` (PR #62), with verification, enrolment and the schedule on: https://github.com/Lukestaz/stock-watch/actions/runs/53281926010.
- **Schedule.** Checks run every 15 minutes from 13:00 to 21:45 UTC, Monday to Friday. The timer uses day names, because [Cloudflare counts Sunday as 1](https://developers.cloudflare.com/workers/configuration/cron-triggers/).
- **Alerts** are opt-in for each stock, by email only, to a verified address. Prices are at least 15 minutes old.
- **Limits.** 20 different stocks across all accounts, 10 alert emails a day per user and 5 a minute shared. Unsent alerts expire after two hours.
- **The older GitHub monitor still runs** for the fixed list in `config/targets.json`, by email and WhatsApp. GitHub starts it about twice a day. A stock on both lists can alert twice.

## Warnings to the owner

- Every check's outcome is stored outside D1, in a second object of the `EstimatesRunner` class, so it survives a blocked database.
- **Failing:** an email goes out after two failed checks in a row.
- **Stopped:** the fund estimates timer looks at 13:40, 15:40, 17:40, 19:40 and 21:40 UTC on weekdays, and emails if the last check is more than 45 minutes old.
- Both share a limit of one email every 24 hours. They go to the `ALERT_TO_EMAIL` Worker secret, or to `GMAIL_USER` if that is absent, and do not count against the alert mail budget.
- **Test:** one test email goes out on the first estimates run after PR #62 was deployed, due 2027-01-02 11:40 UTC. Changing `TEST_EMAIL` in `worker/src/account-alert-health.mjs` sends another.
- `/api/health` shows `checksWorking`, `lastCheck` and `warningEmailTest` under `friendsAlerts`. `accepted` means Gmail took the email, not that it was seen. The top-level `ok` does not depend on them.

## Database use

Cloudflare's free D1 plan allows [5 million rows read and 100,000 written a day](https://developers.cloudflare.com/d1/platform/pricing/), shared by every app on the account. On 30 and 31 December UTC the writes ran out and alert checks failed.

- PR #58 stopped fund prices being rewritten every two hours, the largest cause.
- PR #60 saves each watched stock once a check. In a local comparison on 54,000 random bars, old and new code left identical monitors, events and queued emails, with 336,912 rows written before and 23,712 after. That comparison is not in the test suite.
- Each check also deletes expired sign-in attempts and sessions, up to 500 of each.

## Known gaps

- If Cloudflare starts neither timer, or the app is down, no warning is sent.
- Nothing caps deliberate flooding of the public pages.
- The CPU time of an alert check has not been measured against [the free plan's 10 ms](https://developers.cloudflare.com/workers/platform/limits/).
- How long to keep old alert events and deliveries is not decided.

## Next steps

1. Confirm the test email was accepted and received.
2. After 2027-01-04 13:00 UTC, confirm the first alert check on this version and compare its D1 use.
3. Then decide whether to retire the older GitHub monitor. First check that its stocks are in the owner's account and that its WhatsApp messages are not needed.

Design and owner decisions: [account-alerts-design.md](account-alerts-design.md). Older records: [friends-alerts-history.md](friends-alerts-history.md).
