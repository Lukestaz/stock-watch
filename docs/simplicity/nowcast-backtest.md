# Simplicity nowcast backtest

Run 2026-12-29 NZDT. The app shows estimates only where [In the app](#in-the-app) says so. They are stored apart from official prices and never used by any alert.

## Question

Simplicity publishes a unit price about two working days after its date ([provider explanation](https://help.simplicity.kiwi/portal/en/kb/articles/how-does-unit-pricing-work)). Can market moves that are already known estimate the missing prices better than assuming no change?

## Answer

Yes for the diversified and global funds. Weak for NZ Share and NZ Bond. Two days ahead, which matches the normal delay:

| Fund | Average error | Error if you assume no change | Error removed | 95% of errors within | Worst | 80% band held | 95% band held |
|---|---|---|---|---|---|---|---|
| KiwiSaver High Growth | 0.20% | 0.73% | 73% | 0.47% | 0.87% | 90% | 97% |
| KiwiSaver Growth | 0.16% | 0.59% | 73% | 0.40% | 0.70% | 89% | 96% |
| KiwiSaver Balanced | 0.13% | 0.45% | 71% | 0.32% | 0.60% | 90% | 98% |
| KiwiSaver Default | 0.14% | 0.46% | 69% | 0.36% | 0.66% | 91% | 98% |
| KiwiSaver Conservative | 0.07% | 0.18% | 61% | 0.18% | 0.28% | 86% | 99% |
| KiwiSaver Defensive | 0.01% | 0.03% | 52% | 0.03% | 0.11% | 76% | 93% |
| Investment High Growth | 0.20% | 0.73% | 73% | 0.49% | 0.86% | 91% | 97% |
| Investment Growth | 0.16% | 0.59% | 73% | 0.41% | 0.72% | 90% | 97% |
| Investment Balanced | 0.13% | 0.45% | 71% | 0.32% | 0.61% | 90% | 98% |
| Investment Conservative | 0.07% | 0.18% | 61% | 0.18% | 0.29% | 86% | 99% |
| Investment NZ Share | 0.49% | 0.77% | 36% | 1.23% | 1.85% | 89% | 99% |
| Investment NZ Bond | 0.19% | 0.25% | 25% | 0.49% | 0.89% | 84% | 97% |
| Investment NZ Cash | 0.01% | 0.03% | 59% | 0.03% | 0.03% | 82% | 93% |
| Investment Hedged Global Share | 0.15% | 1.06% | 86% | 0.41% | 0.85% | 90% | 98% |
| Investment Unhedged Global Share | 0.28% | 1.01% | 72% | 0.71% | 1.13% | 84% | 97% |
| Investment Hedged Global Bond | 0.09% | 0.26% | 66% | 0.22% | 0.35% | 78% | 96% |

184 test days per fund, 2026-04-02 to 2026-12-23. One, three and four day results come from the same script.

## Through the current day

A New Zealand day starts well before the US market closes on that date. The same method can run with the latest US moves missing. Average error two fund days ahead:

| Fund | After the US close | One close missing | Two closes missing | No change | 95% band held, one missing |
|---|---|---|---|---|---|
| KiwiSaver High Growth | 0.20% | 0.53% | 0.74% | 0.73% | 96% |
| KiwiSaver Growth | 0.16% | 0.43% | 0.60% | 0.59% | 96% |
| KiwiSaver Balanced | 0.13% | 0.33% | 0.46% | 0.45% | 96% |
| KiwiSaver Default | 0.14% | 0.34% | 0.47% | 0.46% | 96% |
| KiwiSaver Conservative | 0.07% | 0.14% | 0.19% | 0.18% | 97% |
| Investment High Growth | 0.20% | 0.52% | 0.74% | 0.73% | 96% |
| Investment Growth | 0.16% | 0.43% | 0.60% | 0.59% | 96% |
| Investment Balanced | 0.13% | 0.33% | 0.46% | 0.45% | 96% |
| Investment Conservative | 0.07% | 0.14% | 0.19% | 0.18% | 97% |
| Investment Hedged Global Share | 0.15% | 0.73% | 1.07% | 1.06% | 94% |
| Investment Unhedged Global Share | 0.28% | 0.73% | 1.00% | 1.01% | 92% |
| Investment Hedged Global Bond | 0.09% | 0.18% | 0.26% | 0.26% | 95% |

- For the current day this is about as good as carrying the previous estimate forward. One day ahead with its close missing it is no better than no change.
- With two closes missing, which happens before about 10 am NZ time, it is no better than no change two days ahead. It helps only when older unpublished days are included.
- It is shown because the honest range is useful, not because the middle figure is accurate. The app marks these days as much less certain.
- Part-day or pre-market US prices might help. That has not been tested.

## 23 December check

Official prices for 2026-12-23 were published after the first estimates went live. Recalculated from official prices up to 2026-12-22, all twelve shown funds landed inside their 95% range and eleven of twelve beat no change. Hedged Global Bond tied. High Growth missed by 0.19% against 0.65%. The largest miss was 0.37% for Unhedged Global Share against 1.07%. This is one day and a reconstruction, so it is not stored or counted as a tracked result.

## Method

- Inputs: official unit prices, daily closes for SPY, VEA, EEM, ENZL, AGG and BNDX from the app's own price service, and ECB reference rates for NZD to USD, EUR and JPY from Frankfurter.
- Each fund's daily log move is fitted to those nine moves on the same date and one fund day earlier. Ridge regression, latest 250 days, the same settings for every fund.
- Walk forward: each forecast is fitted only on prices already published at that point. The error bands use only earlier errors that could already be seen. Tests check both rules.
- Fees and hedging are not modelled separately. They are absorbed by the fit to official net prices, which already include them.

## What this does and does not show

- An accurate estimate for a date needs the US close on that date, which is the next morning in New Zealand.
- One rate and market period of about nine months. No severe crash is in the test period.
- Same-day and one-day-earlier links were checked on the full period before the proxies were fixed, so the choice of inputs is not fully out of sample. The fitted weights are.
- Proxy prices exclude dividends, so ETF dividend dates add small errors.
- NZ shares and NZ bonds have no local daily proxy here. That is the likely reason those two funds are weak. ENZL trades in US hours.
- Unlisted holdings are not modelled. A revaluation of property or private assets would be missed.
- The bands were a little wide: the 95% band usually held 96% to 99% of the time. For Defensive and NZ Cash it held 93%, but errors there are about 0.01%.
- Overlapping two and three day errors are not independent, so effective samples are smaller than the day counts.
- The link from fund name to CSV file is still recorded as unverified. Redistribution terms are still undecided. No fund prices are committed here.

## Suggested readiness

| Use | Funds |
|---|---|
| Good enough to show as a labelled estimate with a range | High Growth, Growth, Balanced, Default, Conservative, Hedged Global Share, Unhedged Global Share, Hedged Global Bond |
| Little value, price barely moves | Defensive, NZ Cash |
| Not ready, needs a local proxy | NZ Share, NZ Bond |

The owner accepted this on 2026-12-29: build labelled estimates for the first group only.

## In the app

`worker/src/simplicity-nowcast.mjs` repeats this method. Tests hold it to the Python result, including days before the US close.

- It estimates at most four unpublished fund days, the range tested here, and never past today in New Zealand. Fund days are weekdays except NZ national public holidays, which matches every weekday gap in the official prices from 2024-12-30 to 2026-12-23.
- At most two weekdays of US prices may be missing.
- A US day counts only once every input is past 21:00 UTC that day, so a part-day price is never used as a close.
- The first version of the script treated US trading days as fund days. That was wrong for NZ holidays such as 2026-12-28 and is fixed. The backtest was not affected because it uses official fund dates.
- The range now uses every past error the backtest bands use. The script had left out the first 60, which made the live range a little too narrow.
- On the chart, estimates are a dashed purple line with a shaded 95% range in their own strip after the last official price. The strip has a fixed width, so days there are drawn wider. The official line, change figures and table never include them.
- No estimate is shown when the official price is stale, when inputs are missing, or when the recent average miss is too large against assuming no change: more than 60% of it after the US close, or more than 110% before it.
- Days before the US close have a fainter dotted line and band.

## Storage and tracking

- `.github/workflows/simplicity-estimates.yml` is the backup, and runs `scripts/simplicity-estimates.mjs` twice a day on GitHub. The main job is `worker/src/simplicity-estimates-run.mjs`, on a Cloudflare timer every two hours. See [simplicity-status.md](../simplicity-status.md) for whether it is deployed. Both use the same code and the table from migration `0011_simplicity_estimates.sql`.
- Each estimate goes in `simplicity_estimates`, apart from official prices, with the official price it started from, the last market day used, the method version and the time made. Triggers block edits and deletions. The same inputs never store a second row.
- `/api/v1/estimates` is read only. It returns estimates for days with no official price yet, and scores past ones when the official price arrives. The latest estimate for a day counts. After-close and before-close estimates are scored separately, each against no change.
- An estimate always starts from an earlier official price, so it never used the one it is scored on. The app can hold an official price up to about two hours after it is published, so a few estimates may be stored after publication but before the app has seen it.
- If the method changes, change `METHOD` so old and new results stay distinguishable.

## Run it

```
cd research/nowcast
python -m unittest
python nowcast.py --json results.json
```

Results move as new prices arrive. The price service keeps about two years of history, so the test window rolls forward.
