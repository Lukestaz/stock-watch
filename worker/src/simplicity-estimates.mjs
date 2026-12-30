// Read-only view of tracked estimates against official prices. simplicity-estimates-run.mjs writes them.
// Funds whose backtest was good enough to show. See docs/simplicity/nowcast-backtest.md.
export const ESTIMATED = ['kiwisaver:high-growth', 'kiwisaver:growth', 'kiwisaver:balanced', 'kiwisaver:default', 'kiwisaver:conservative', 'investment:high-growth', 'investment:growth', 'investment:balanced', 'investment:conservative', 'investment:hedged-global-share', 'investment:unhedged-global-share', 'investment:hedged-global-bond'].map(id => 'simplicity:' + id);
const WINDOW = 180 * 86400000;
const reply = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });

// Later market data wins, then the later official price it started from, then the later run.
const newer = (a, b) => !b || a.market_until > b.market_until || (a.market_until === b.market_until && (a.base_date > b.base_date || (a.base_date === b.base_date && a.made_at > b.made_at)));
function score(pairs) {
  if (!pairs.length) return { count: 0 };
  const average = pick => pairs.reduce((sum, [e, official]) => sum + Math.abs(pick(e) / official - 1), 0) / pairs.length;
  return { count: pairs.length, inside: pairs.filter(([e, official]) => official >= e.low && official <= e.high).length, averageMiss: average(e => e.price), noChangeMiss: average(e => e.base_price) };
}
// rows: stored estimates. official: published prices. An estimate always started from an earlier official price, so it never saw the one it is scored on.
export function summarise(rows, official) {
  const prices = new Map(official.map(r => [r.as_of_date, r.price])), last = [...prices.keys()].sort().at(-1) || '';
  const best = new Map();
  for (const row of rows) {
    const day = best.get(row.for_date) || {}, kind = row.lag ? 'early' : 'closed';
    if (newer(row, day[kind])) day[kind] = row;
    if (newer(row, day.any)) day.any = row;
    best.set(row.for_date, day);
  }
  const days = [...best].sort((a, b) => a[0] < b[0] ? -1 : 1), done = days.filter(([date]) => prices.has(date));
  const pairs = kind => done.filter(([, d]) => d[kind]).map(([date, d]) => [d[kind], prices.get(date)]);
  return {
    estimates: days.filter(([date]) => date > last).map(([date, { any: e }]) => ({ date, price: e.price, low: e.low, high: e.high, beforeClose: e.lag > 0, basedOn: e.base_date, marketUntil: e.market_until, madeAt: new Date(e.made_at * 1000).toISOString(), tests: e.tests, averageError: e.average_error, noChangeError: e.no_change_error })),
    track: {
      afterClose: score(pairs('closed')), beforeClose: score(pairs('early')),
      recent: done.slice(-10).reverse().map(([date, { any: e }]) => ({ date, estimate: e.price, low: e.low, high: e.high, official: prices.get(date), beforeClose: e.lag > 0 }))
    }
  };
}
// lastRun reports when the job last ran and how many estimates it made. Counts and dates only.
export function createEstimatesRoute({ now = () => Date.now(), lastRun } = {}) {
  return async function handle(request, env) {
    if (env.SIMPLICITY_READ_ONLY !== 'true') return reply({ error: 'Not found' }, 404);
    const url = new URL(request.url), origin = request.headers.get('Origin'), site = request.headers.get('Sec-Fetch-Site');
    if (!env.APP_ORIGIN || url.origin !== env.APP_ORIGIN || (origin && origin !== env.APP_ORIGIN) || (site && site !== 'same-origin' && site !== 'none')) return reply({ error: 'Origin not allowed' }, 403);
    if (request.method !== 'GET') return reply({ error: 'Method not allowed' }, 405);
    const keys = [...url.searchParams.keys()], series = url.searchParams.get('series'), status = url.pathname.endsWith('/last-run');
    if (status ? keys.length : keys.length !== 1 || !ESTIMATED.includes(series)) return reply({ error: 'Unsupported fund series' }, 400);
    try {
      const ip = request.headers.get('CF-Connecting-IP');
      if (!ip) return reply({ error: 'Rate limiter unavailable' }, 503);
      if (!(await env.ACCOUNT_LIMIT.limit({ key: 'estimates:' + ip }))?.success) return reply({ error: 'Too many requests' }, 429);
      if (status) return reply({ lastRun: await lastRun(env) });
      const from = new Date(now() - WINDOW).toISOString().slice(0, 10);
      const [rows, official] = await env.DB.batch([
        env.DB.prepare('SELECT * FROM simplicity_estimates WHERE series_id=? AND for_date>=?').bind(series, from),
        env.DB.prepare('SELECT as_of_date,price FROM simplicity_observations WHERE series_id=? AND as_of_date>=?').bind(series, from)
      ]);
      if (rows.success !== true || official.success !== true) throw Error('Estimates unavailable');
      return reply({ series, notice: { official: false, executableSwitchPrice: false }, ...summarise(rows.results, official.results) });
    } catch { return reply({ error: 'Estimates unavailable' }, 503); }
  };
}
