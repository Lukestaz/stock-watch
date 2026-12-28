// Estimates of Simplicity unit prices that are not published yet.
// Same method as research/nowcast/nowcast.py. Results are display only: never stored, never used by alerts.
export const ETFS = ['SPY', 'VEA', 'EEM', 'ENZL', 'AGG', 'BNDX'];
const FX = ['USD', 'EUR', 'JPY'], RIDGE = 1, TRAIN = 250, MIN_ERRORS = 60;
export const MAX_DAYS = 3;
// Funds whose backtest was good enough to show. See docs/simplicity/nowcast-backtest.md.
const READY = new Set(['kiwisaver:high-growth', 'kiwisaver:growth', 'kiwisaver:balanced', 'kiwisaver:default', 'kiwisaver:conservative', 'investment:high-growth', 'investment:growth', 'investment:balanced', 'investment:conservative', 'investment:hedged-global-share', 'investment:unhedged-global-share', 'investment:hedged-global-bond'].map(id => 'simplicity:' + id));
export const canEstimate = seriesId => READY.has(seriesId);

const DAY = 86400000, time = iso => Date.parse(iso + 'T00:00:00Z'), iso = ms => new Date(ms).toISOString().slice(0, 10);
const weekday = ms => new Date(ms).getUTCDay();
// Set by Te Kāhui o Matariki Public Holiday Act 2022, Schedule 1.
const MATARIKI = {2024:'06-28',2025:'06-20',2026:'07-10',2027:'06-25',2028:'07-14',2029:'07-06',2030:'06-21',2031:'07-11',2032:'07-02',2033:'06-24',2034:'07-07',2035:'06-29'};
function easterSunday(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = b >> 2, e = b % 4, g = Math.floor((8 * b + 13) / 25), h = (19 * a + b - d - g + 15) % 30, k = c % 4, l = (32 + 2 * e + 2 * (c >> 2) - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  return Date.UTC(y, Math.floor((h + l - 7 * m + 114) / 31) - 1, (h + l - 7 * m + 114) % 31 + 1);
}
const holidays = new Map();
function nzHolidays(y) {
  if (holidays.has(y)) return holidays.get(y);
  const at = (m, d) => Date.UTC(y, m - 1, d), monday = ms => ms + (8 - weekday(ms)) % 7 * DAY;
  const single = ms => [6, 0].includes(weekday(ms)) ? monday(ms) : ms;
  // Two holidays in a row: a Saturday moves to Monday, a Sunday to Tuesday unless it is the first of the pair.
  const pair = (first, second) => {
    const a = weekday(first), b = weekday(second);
    return [a === 6 || a === 0 ? monday(first) + (a === 0 ? DAY : 0) : first, b === 6 ? monday(second) : b === 0 ? monday(second) + DAY : second];
  };
  const easter = easterSunday(y), out = new Set([...pair(at(1, 1), at(1, 2)), single(at(2, 6)), easter - 2 * DAY, easter + DAY, single(at(4, 25)), monday(at(6, 1)), monday(at(10, 22)), ...pair(at(12, 25), at(12, 26))].map(iso));
  if (MATARIKI[y]) out.add(`${y}-${MATARIKI[y]}`);
  holidays.set(y, out);
  return out;
}
// Simplicity prices every weekday except national public holidays. After the Matariki table ends, no estimates.
export const isFundDay = day => { const ms = time(day), y = Number(day.slice(0, 4)); return !!MATARIKI[y] && ![0, 6].includes(weekday(ms)) && !nzHolidays(y).has(day); };

// Closing prices only. The last bar is dropped until the US market has shut for that day (21:00 UTC covers summer and winter).
export function buildMarket(stocks, rates) {
  const market = [], ends = [];
  for (const symbol of ETFS) {
    const s = stocks[symbol], cutoff = Date.parse(s?.historyDataCutoff);
    if (s?.symbol !== symbol || !Number.isFinite(cutoff) || !Array.isArray(s.history) || !s.history.length) throw Error('Invalid market data');
    ends.push(iso(cutoff - 21 * 3600000));
    market.push(s.history.map(b => [String(b.t).slice(0, 10), b.c]));
  }
  const fxDays = Object.keys(rates?.rates || {}).sort();
  if (rates?.base !== 'NZD' || !fxDays.length) throw Error('Invalid exchange rates');
  ends.push(fxDays.at(-1));
  for (const code of FX) market.push(fxDays.map(d => [d, rates.rates[d][code]]));
  const until = ends.sort()[0];
  const series = market.map(rows => rows.filter(r => r[0] <= until).sort((a, b) => a[0] < b[0] ? -1 : 1));
  for (const rows of series) if (!rows.length || rows.some(r => !Number.isFinite(time(r[0])) || !Number.isFinite(r[1]) || r[1] <= 0) || time(until) - time(rows.at(-1)[0]) > 5 * DAY) throw Error('Market data is incomplete');
  return { series, until };
}
function asOf(rows, days) {
  let i = 0, last = NaN;
  return days.map(day => { while (i < rows.length && rows[i][0] <= day) last = rows[i++][1]; return last; });
}
function solve(A, b) {
  const n = b.length;
  for (let i = 0; i < n; i++) {
    let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
    [A[i], A[p]] = [A[p], A[i]]; [b[i], b[p]] = [b[p], b[i]];
    for (let r = i + 1; r < n; r++) { const f = A[r][i] / A[i][i]; for (let c = i; c < n; c++) A[r][c] -= f * A[i][c]; b[r] -= f * b[i]; }
  }
  for (let i = n - 1; i >= 0; i--) { for (let c = i + 1; c < n; c++) b[i] -= A[i][c] * b[c]; b[i] /= A[i][i]; }
  return b;
}
function fit(X, y, from, to) {
  const n = to - from + 1, k = X[0].length, mean = Array(k).fill(0), scale = Array(k).fill(0); let centre = 0;
  for (let r = from; r <= to; r++) { centre += y[r] / n; for (let c = 0; c < k; c++) mean[c] += X[r][c] / n; }
  for (let r = from; r <= to; r++) for (let c = 0; c < k; c++) scale[c] += (X[r][c] - mean[c]) ** 2 / n;
  for (let c = 0; c < k; c++) scale[c] = Math.sqrt(scale[c]) || 1;
  const A = Array.from({ length: k }, (_, i) => Array.from({ length: k }, (_, j) => i === j ? RIDGE : 0)), b = Array(k).fill(0), z = Array(k);
  for (let r = from; r <= to; r++) {
    for (let c = 0; c < k; c++) z[c] = (X[r][c] - mean[c]) / scale[c];
    for (let i = 0; i < k; i++) { b[i] += z[i] * (y[r] - centre); for (let j = 0; j <= i; j++) A[i][j] += z[i] * z[j]; }
  }
  for (let i = 0; i < k; i++) for (let j = i + 1; j < k; j++) A[i][j] = A[j][i];
  const beta = solve(A, b);
  return row => row.reduce((sum, v, c) => sum + (v - mean[c]) / scale[c] * beta[c], centre);
}
// history: official prices, oldest first. Returns one entry per unpublished fund day, or [] when there is nothing to estimate.
export function estimatePrices(history, { series, until }) {
  const last = history.at(-1), start = series.map(r => r[0][0]).sort().at(-1), ahead = [];
  for (let ms = time(last.asOfDate) + DAY; iso(ms) <= until && ahead.length < MAX_DAYS; ms += DAY) if (isFundDay(iso(ms))) ahead.push(iso(ms));
  if (!ahead.length) return [];
  const known = history.filter(r => r.asOfDate >= start), days = [...known.map(r => r.asOfDate), ...ahead];
  const levels = series.map(rows => asOf(rows, days)), move = (v, i) => Math.log(v[i] / v[i - 1]);
  const X = [], y = [];
  for (let i = 2; i < days.length; i++) {
    X.push([...levels.map(v => move(v, i)), ...levels.map(v => move(v, i - 1))]);
    if (i < known.length) y.push(Math.log(known[i].price / known[i - 1].price));
  }
  if (y.length < TRAIN + MIN_ERRORS + MAX_DAYS || X.some(r => r.some(v => !Number.isFinite(v)))) throw Error('Not enough history');
  const end = y.length - 1, errors = ahead.map(() => []), actuals = ahead.map(() => []); let moves;
  // Each fit sees only prices published by day p. Its errors on later days set the range.
  for (let p = TRAIN - 1; p <= end; p++) {
    const predict = fit(X, y, p - TRAIN + 1, p); let guess = 0, actual = 0;
    if (p === end) { moves = ahead.map((_, h) => guess += predict(X[p + 1 + h])); break; }
    for (let h = 0; h < ahead.length && p + 1 + h <= end; h++) { guess += predict(X[p + 1 + h]); actual += y[p + 1 + h]; errors[h].push(Math.abs(guess - actual)); actuals[h].push(Math.abs(actual)); }
  }
  const average = a => a.reduce((s, v) => s + v, 0) / a.length;
  return ahead.map((date, h) => {
    const recent = errors[h].slice(-TRAIN), ranked = [...recent].sort((a, b) => a - b), band = ranked[Math.min(ranked.length, Math.ceil(.95 * (ranked.length + 1))) - 1];
    return { date, price: last.price * Math.exp(moves[h]), low: last.price * Math.exp(moves[h] - band), high: last.price * Math.exp(moves[h] + band), averageError: average(recent), noChangeError: average(actuals[h].slice(-TRAIN)), tests: recent.length };
  });
}
export async function loadMarket(request = fetch) {
  const read = async (url, options) => { const r = await request(url, { ...options, signal: AbortSignal.timeout(20000) }); if (!r.ok) throw Error('Market data unavailable'); return r.json(); };
  const from = iso(Date.now() - 745 * DAY);
  const [rates, ...stocks] = await Promise.all([read(`https://api.frankfurter.dev/v1/${from}..?base=NZD&symbols=${FX}`, { credentials: 'omit', referrerPolicy: 'no-referrer' }), ...ETFS.map(s => read('/api/v1/stock?symbol=' + s, { credentials: 'same-origin' }))]);
  return buildMarket(Object.fromEntries(ETFS.map((s, i) => [s, stocks[i]])), rates);
}
