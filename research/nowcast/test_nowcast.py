import math, unittest
from datetime import date, timedelta
import numpy as np
import nowcast as n


def world(days=420, seed=1):
    rng = np.random.default_rng(seed)
    dates = [date(2024, 1, 1) + timedelta(d) for d in range(days)]
    moves = rng.normal(0, .01, (days, len(n.PROXIES)))
    market = {p: dict(zip(dates, 100 * np.exp(np.cumsum(moves[:, i])))) for i, p in enumerate(n.PROXIES)}
    fund = np.exp(np.cumsum(.6 * moves[:, 0] + .2 * moves[:, 6] + rng.normal(0, .0005, days)))
    return market, dict(zip(dates, map(float, fund)))


class NowcastTests(unittest.TestCase):
    def test_parses_official_csv_and_rejects_conflicts(self):
        self.assertEqual(n.parse_fund('Date,Price\n02-01-2026,1.10\n\n01-01-2026,1.00\n'), {date(2026, 1, 1): 1.0, date(2026, 1, 2): 1.1})
        with self.assertRaises(ValueError):
            n.parse_fund('01-01-2026,1.00\n01-01-2026,1.01\n')

    def test_as_of_never_looks_forward(self):
        out = n.as_of({date(2026, 1, 2): 5.0, date(2026, 1, 6): 9.0}, [date(2026, 1, 1), date(2026, 1, 2), date(2026, 1, 5)])
        self.assertTrue(math.isnan(out[0]))
        self.assertEqual(list(out[1:]), [5.0, 5.0])

    def test_unpublished_prices_cannot_change_a_forecast(self):
        market, prices = world()
        _, X, y = n.rows_for(market, prices)
        before = n.predict(X, y, 300, 302)
        changed = y.copy()
        changed[301:] += .5
        self.assertEqual(before, n.predict(X, changed, 300, 302))

    def test_band_ignores_errors_not_yet_observable(self):
        market, prices = world()
        _, X, y = n.rows_for(market, prices)
        changed = y.copy()
        changed[-1] += .5
        a, b = n.backtest(X, y, 2), n.backtest(X, changed, 2)
        self.assertEqual([r[3:] for r in a], [r[3:] for r in b])
        self.assertEqual([r[1] for r in a], [r[1] for r in b])

    def test_recovers_a_known_relationship_with_sensible_coverage(self):
        market, prices = world()
        _, X, y = n.rows_for(market, prices)
        s = n.score(n.backtest(X, y, 2))
        self.assertGreater(s['removed'], 80)
        self.assertGreater(s['cover95'], 88)

    def test_early_estimates_ignore_moves_after_the_cutoff(self):
        market, prices = world()
        days, X, y = n.rows_for(market, prices)
        cutoff = days[301]
        before = n.predict_early(market, days, X, y, 300, 302, cutoff)
        changed = {p: {d: v * (2 if d > cutoff else 1) for d, v in s.items()} for p, s in market.items()}
        _, X2, _ = n.rows_for(changed, prices)
        self.assertEqual(before, n.predict_early(changed, days, X2, y, 300, 302, cutoff))
        self.assertAlmostEqual(n.predict(X, y, 300, 302), n.predict_early(market, days, X, y, 300, 302, days[302]))

    def test_no_estimate_when_official_prices_are_current(self):
        market, prices = world()
        self.assertEqual(n.estimate(market, prices, []), [])

    def test_estimate_brackets_the_real_price(self):
        market, prices = world()
        dates = sorted(prices)
        known = {d: prices[d] for d in dates[:-2]}
        out = n.estimate(market, known, dates[-2:])
        self.assertEqual([o['date'] for o in out], [d.isoformat() for d in dates[-2:]])
        for o in out:
            self.assertLess(o['low95'], o['estimate'])
            self.assertLess(o['estimate'], o['high95'])
            self.assertLess(abs(o['estimate'] / prices[date.fromisoformat(o['date'])] - 1), .01)


if __name__ == '__main__':
    unittest.main()
