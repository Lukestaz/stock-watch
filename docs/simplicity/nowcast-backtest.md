# Simplicity nowcast backtest

Run 2026-12-29 NZDT. The app shows estimates only where [In the app](#in-the-app) says so. None is stored with official prices or used by any alert.

## Question

Simplicity publishes a unit price about two working days after its date ([provider explanation](https://help.simplicity.kiwi/portal/en/kb/articles/how-does-unit-pricing-work)). Can market moves that are already known estimate the missing prices better than assuming no change?

## Answer

Yes for the diversified and global funds. Weak for NZ Share and NZ Bond. Two days ahead, which matches the normal delay:

| Fund | Average error | Error if you assume no change | Error removed | 95% of errors within | Worst | 80% band held | 95% band held |
|---|---|---|---|---|---|---|---|
| KiwiSaver High Growth | 0.19% | 0.73% | 73% | 0.47% | 0.87% | 90% | 97% |
| KiwiSaver Growth | 0.16% | 0.59% | 73% | 0.40% | 0.70% | 89% | 96% |
| KiwiSaver Balanced | 0.13% | 0.45% | 71% | 0.32% | 0.60% | 90% | 98% |
| KiwiSaver Default | 0.14% | 0.46% | 69% | 0.36% | 0.66% | 91% | 98% |
| KiwiSaver Conservative | 0.07% | 0.18% | 61% | 0.19% | 0.28% | 86% | 99% |
| KiwiSaver Defensive | 0.01% | 0.03% | 52% | 0.03% | 0.11% | 75% | 93% |
| Investment High Growth | 0.20% | 0.73% | 73% | 0.49% | 0.86% | 91% | 97% |
| Investment Growth | 0.16% | 0.59% | 73% | 0.41% | 0.72% | 90% | 97% |
| Investment Balanced | 0.13% | 0.45% | 71% | 0.32% | 0.61% | 90% | 98% |
| Investment Conservative | 0.07% | 0.18% | 61% | 0.18% | 0.29% | 86% | 99% |
| Investment NZ Share | 0.49% | 0.77% | 37% | 1.23% | 1.85% | 89% | 99% |
| Investment NZ Bond | 0.19% | 0.25% | 25% | 0.49% | 0.89% | 84% | 97% |
| Investment NZ Cash | 0.01% | 0.02% | 59% | 0.03% | 0.03% | 81% | 93% |
| Investment Hedged Global Share | 0.15% | 1.06% | 86% | 0.41% | 0.85% | 90% | 98% |
| Investment Unhedged Global Share | 0.28% | 1.01% | 73% | 0.71% | 1.13% | 84% | 97% |
| Investment Hedged Global Bond | 0.09% | 0.26% | 66% | 0.22% | 0.35% | 78% | 96% |

183 test days per fund, 2026-04-02 to 2026-12-22. One and three day results come from the same script.

## Method

- Inputs: official unit prices, daily closes for SPY, VEA, EEM, ENZL, AGG and BNDX from the app's own price service, and ECB reference rates for NZD to USD, EUR and JPY from Frankfurter.
- Each fund's daily log move is fitted to those nine moves on the same date and one fund day earlier. Ridge regression, latest 250 days, the same settings for every fund.
- Walk forward: each forecast is fitted only on prices already published at that point. The error bands use only earlier errors that could already be seen. Tests check both rules.
- Fees and hedging are not modelled separately. They are absorbed by the fit to official net prices, which already include them.

## What this does and does not show

- The estimate for a date is only possible after the US close on that date, which is the next morning in New Zealand.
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

`site/simplicity-nowcast.mjs` repeats this method in the browser. A test holds it to the Python result.

- It estimates at most three unpublished fund days, the range tested here. Fund days are weekdays except NZ national public holidays, which matches every weekday gap in the official prices from 2024-12-30 to 2026-12-22.
- A US day counts only once every input is past 21:00 UTC that day, so a part-day price is never used as a close.
- The first version of the script treated US trading days as fund days. That was wrong for NZ holidays such as 2026-12-28 and is fixed. The backtest was not affected because it uses official fund dates.
- The range now uses every past error the backtest bands use. The script had left out the first 60, which made the live range a little too narrow.
- On the chart, estimates are a dashed purple line with a shaded 95% range in their own strip after the last official price. The strip has a fixed width, so days there are drawn wider. The official line, change figures and table never include them.
- No estimate is shown when the official price is stale, when inputs are missing, or when the recent average miss is more than 60% of the miss from assuming no change.

## Run it

```
cd research/nowcast
python -m unittest
python nowcast.py --json results.json
```

Results move as new prices arrive. The price service keeps about two years of history, so the test window rolls forward.
