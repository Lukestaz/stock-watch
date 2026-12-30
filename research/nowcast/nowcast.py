"""Walk-forward nowcast research for Simplicity unit prices. Research only: nothing here feeds the app.

A fund price dated D is published about two working days later. This estimates the
unpublished price from market moves already known at the US close on D, using
coefficients fitted only on fund prices that were already published.
"""
import argparse, json, math, urllib.request
from datetime import date, timedelta
import numpy as np

PRICES = 'https://stock-watch-prices.lukestaz.workers.dev/v1/stock?symbol='
FX = 'https://api.frankfurter.dev/v1/{start}..?base=NZD&symbols=USD,EUR,JPY'
FUNDS = 'https://d1g0vrcwq8cgqg.cloudfront.net/unit-prices/{}.csv'
# Series id -> official CSV name. The mapping is recorded as unverified in docs/simplicity-history.md.
SERIES = {
    'kiwisaver:high-growth': 'highgrowth', 'kiwisaver:growth': 'growth', 'kiwisaver:balanced': 'balanced',
    'kiwisaver:default': 'default', 'kiwisaver:conservative': 'conservative', 'kiwisaver:defensive': 'defensive',
    'investment:high-growth': 'invhighgrowth', 'investment:growth': 'invgrowth', 'investment:balanced': 'invbalanced',
    'investment:conservative': 'invconservative', 'investment:nz-share': 'nzshare', 'investment:nz-bond': 'nzbond',
    'investment:nz-cash': 'invnzcash', 'investment:hedged-global-share': 'invhedgedglobalshare',
    'investment:unhedged-global-share': 'invunhedgedglobalshare', 'investment:hedged-global-bond': 'invhedgedglobalbond',
}
# One fixed list for every fund, each at the same date and one fund day earlier. No per-fund selection.
PROXIES = ['SPY', 'VEA', 'EEM', 'ENZL', 'AGG', 'BNDX', 'NZDUSD', 'NZDEUR', 'NZDJPY']
RIDGE, TRAIN, MIN_ERRORS = 1.0, 250, 60
# (fund days ahead, weekdays of market data still missing for the target date)
CASES = ((1, 0), (2, 0), (3, 0), (4, 0), (1, 1), (2, 1), (3, 1), (4, 1), (2, 2), (3, 2), (4, 2))


def parse_fund(text):
    out = {}
    for line in text.splitlines():
        cells = line.strip().split(',')
        if len(cells) != 2 or cells[0] == 'Date' or not cells[0]:
            continue
        d, m, y = map(int, cells[0].split('-'))
        day, price = date(y, m, d), float(cells[1])
        if price <= 0 or out.get(day, price) != price:
            raise ValueError(f'Bad or conflicting price on {day}')
        out[day] = price
    return dict(sorted(out.items()))


def as_of(series, days):
    """Last value on or before each day. Never looks forward."""
    known, out, i, last = sorted(series), [], 0, math.nan
    for day in days:
        while i < len(known) and known[i] <= day:
            last = series[known[i]]
            i += 1
        out.append(last)
    return np.array(out, float)


def design(market, days):
    """Log moves between fund dates, for the same date and the one before."""
    moves = np.column_stack([np.diff(np.log(as_of(market[p], days)), prepend=np.nan) for p in PROXIES])
    lagged = np.vstack([np.full((1, moves.shape[1]), np.nan), moves[:-1]])
    return np.hstack([moves, lagged])


def fit(X, y):
    mean, scale, centre = X.mean(0), X.std(0), y.mean()
    scale = np.where(scale > 0, scale, 1)
    Z = (X - mean) / scale
    beta = np.linalg.solve(Z.T @ Z + RIDGE * np.eye(Z.shape[1]), Z.T @ (y - centre))
    return lambda rows: centre + ((rows - mean) / scale) @ beta


def predict(X, y, last_published, target):
    """Cumulative log move from the last published row to the target row."""
    first = max(0, last_published - TRAIN + 1)
    model = fit(X[first:last_published + 1], y[first:last_published + 1])
    return float(model(X[last_published + 1:target + 1]).sum())


def weekdays_before(day, count):
    while count:
        day -= timedelta(1)
        count -= day.weekday() < 5
    return day


def predict_early(market, days, X, y, last_published, target, cutoff):
    """As predict, but market moves after the cutoff are unknown and count as no change."""
    first = max(0, last_published - TRAIN + 1)
    model = fit(X[first:last_published + 1], y[first:last_published + 1])
    known = design(market, [min(d, cutoff) for d in days[last_published - 1:target + 1]])[2:]
    return float(model(known).sum())


def half_width(errors, level):
    """Finite-sample quantile of past absolute errors."""
    ranked = sorted(abs(e) for e in errors)
    return ranked[min(len(ranked), math.ceil(level * (len(ranked) + 1))) - 1]


def backtest(X, y, horizon, early=None):
    """One forecast per day. The band uses only errors whose official price was already out."""
    rows, errors = [], {}
    for target in range(TRAIN + horizon - 1, len(y)):
        published = target - horizon
        guess, actual = guess_at(X, y, published, target, early), float(y[published + 1:target + 1].sum())
        if guess is None:
            continue
        known = [errors[t] for t in errors if t <= published]
        errors[target] = guess - actual
        if len(known) >= MIN_ERRORS:
            rows.append((target, guess, actual, half_width(known[-TRAIN:], .8), half_width(known[-TRAIN:], .95)))
    return rows


def guess_at(X, y, published, target, early):
    """early is None, or (market, days, weekdays missing). None when the cutoff falls before the last official price."""
    if not early or not early[2]:
        return predict(X, y, published, target)
    market, days, lag = early
    cutoff = weekdays_before(days[target], lag)
    return None if cutoff < days[published] else predict_early(market, days, X, y, published, target, cutoff)


def past_errors(X, y, horizon, early=None):
    """Every walk-forward error already observable, the same set the backtest bands use."""
    guesses = [(t, guess_at(X, y, t - horizon, t, early)) for t in range(TRAIN + horizon - 1, len(y))]
    return [g - float(y[t - horizon + 1:t + 1].sum()) for t, g in guesses if g is not None]


def score(rows):
    g, a, b80, b95 = (np.array(c, float) for c in list(zip(*rows))[1:])
    e = np.abs(g - a)
    return {'days': len(e), 'mae': 100 * e.mean(), 'noChangeMae': 100 * np.abs(a).mean(),
            'removed': 100 * (1 - e.mean() / np.abs(a).mean()), 'p95': 100 * np.quantile(e, .95), 'worst': 100 * e.max(),
            'cover80': 100 * (e <= b80).mean(), 'cover95': 100 * (e <= b95).mean(), 'width95': 100 * b95[-1]}


def get(url):
    request = urllib.request.Request(url, headers={'User-Agent': 'stock-watch-research'})
    with urllib.request.urlopen(request, timeout=60) as r:
        return r.read().decode()


def load_market():
    market = {}
    for symbol in PROXIES[:6]:
        market[symbol] = {date.fromisoformat(b['t'][:10]): b['c'] for b in json.loads(get(PRICES + symbol))['history']}
    start = min(min(v) for v in market.values())
    rates = json.loads(get(FX.format(start=start - timedelta(days=7))))['rates']
    for code in ('USD', 'EUR', 'JPY'):
        market['NZD' + code] = {date.fromisoformat(d): v[code] for d, v in rates.items()}
    return market


def rows_for(market, prices):
    start = max(min(v) for v in market.values())
    days = [d for d in prices if d >= start]
    X, y = design(market, days), np.diff(np.log([prices[d] for d in days]), prepend=np.nan)
    if not np.isfinite(X[2:]).all() or not np.isfinite(y[2:]).all():
        raise ValueError('Missing market input')
    return days[2:], X[2:], y[2:]


def estimate(market, prices, ahead, lags=None):
    """Estimates for the given unpublished fund days, oldest first. Fund days are NZ business days, not US trading days.

    lags: weekdays of market data missing for each day. The market must not contain them."""
    last = max(prices)
    if not ahead:
        return []
    extended = {**prices, **{d: prices[last] for d in ahead}}
    days, X, y = rows_for(market, extended)
    published, out = days.index(last), []
    for h, day in enumerate(ahead, 1):
        move = predict(X, y, published, published + h)
        errors = past_errors(X[:published + 1], y[:published + 1], h, (market, days, lags[h - 1]) if lags else None)
        band = half_width(errors[-TRAIN:], .95)
        out.append({'date': day.isoformat(), 'estimate': prices[last] * math.exp(move), 'low95': prices[last] * math.exp(move - band), 'high95': prices[last] * math.exp(move + band)})
    return out


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument('--json', help='also write results here')
    args = args.parse_args()
    market, report = load_market(), {}
    for series, name in SERIES.items():
        prices = parse_fund(get(FUNDS.format(name)))
        days, X, y = rows_for(market, prices)
        report[series] = {'lastOfficial': [days[-1].isoformat(), prices[days[-1]]], 'horizons': {}}
        for h, lag in CASES:
            rows = backtest(X, y, h, (market, days, lag))
            s = report[series]['horizons'][f'{h}d, {lag} missing'] = {**score(rows), 'from': days[rows[0][0]].isoformat(), 'to': days[rows[-1][0]].isoformat()}
            print(f"{series:34} {h}d missing={lag} n={s['days']} mae={s['mae']:.3f} none={s['noChangeMae']:.3f} removed={s['removed']:.0f}% p95={s['p95']:.2f} worst={s['worst']:.2f} cov80={s['cover80']:.0f} cov95={s['cover95']:.0f} {s['from']}..{s['to']}")
    if args.json:
        json.dump(report, open(args.json, 'w'), indent=1)


if __name__ == '__main__':
    main()
