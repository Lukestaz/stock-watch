import { DOWNLOAD_EVIDENCE } from './simplicity-feed-health.mjs';

const HEADERS = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
const OPEN = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Max-Age': '86400' };
const NOTICE = { officialObservationsOnly: true, executableSwitchPrice: false, identityVerified: false };
export const BULK_DEFAULT_DAYS = 30;
export const BULK_MAX_DAYS = 90;

const reply = (body, status = 200, extra = {}) => Response.json(body, { status, headers: { ...HEADERS, ...OPEN, ...extra } });

export function nzDate(ms) {
  const parts = new Intl.DateTimeFormat('en-NZ', { timeZone: 'Pacific/Auckland', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(ms));
  const part = type => parts.find(value => value.type === type).value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}
export function shiftDate(date, days) {
  return new Date(Date.parse(date + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10);
}

// Each query looks up one series at a time through the primary key. Filtering or grouping the whole table read
// about 45,000 rows a call, so about 110 calls used up D1's free daily reads for every app on the account.
const QUERIES = [
  'SELECT series_id,fetched_at,checked_at,fresh_until FROM simplicity_fetch_state',
  `SELECT o.series_id,o.as_of_date,o.price FROM simplicity_fetch_state s CROSS JOIN simplicity_observations o
    ON o.series_id=s.series_id AND o.as_of_date>=? ORDER BY o.series_id,o.as_of_date`,
  'SELECT s.series_id,(SELECT MAX(as_of_date) FROM simplicity_observations o WHERE o.series_id=s.series_id) AS latest FROM simplicity_fetch_state s'
];

// Read-only: one D1 batch, no refresh, no upstream fetch. Statuses describe stored data only.
// The longest window is read once and kept for reuseSeconds in this Worker instance, whatever days a caller asks for.
export function createSimplicityBulkRoute({ now = () => Date.now(), reuseSeconds = 0 } = {}) {
  let kept = null;
  async function load(db, at) {
    if (kept && at < kept.until) return kept.data;
    const from = shiftDate(nzDate(at), -(BULK_MAX_DAYS - 1));
    const result = await db.batch(QUERIES.map((sql, i) => db.prepare(sql).bind(...(i === 1 ? [from] : []))));
    if (result.length !== 3 || result.some(item => item.success !== true)) throw Error('Fund store unavailable');
    const data = { at, rows: result.map(item => item.results) };
    if (reuseSeconds) kept = { data, until: at + reuseSeconds * 1000 };
    return data;
  }
  return async function handle(request, env) {
    if (env.SIMPLICITY_READ_ONLY !== 'true') return reply({ error: 'Not found' }, 404);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...HEADERS, ...OPEN } });
    if (request.method !== 'GET') return reply({ error: 'Method not allowed' }, 405);
    const url = new URL(request.url);
    const keys = [...url.searchParams.keys()];
    if (keys.length > 1 || (keys.length === 1 && keys[0] !== 'days')) return reply({ error: 'Only an optional days parameter is allowed' }, 400);
    let days = BULK_DEFAULT_DAYS;
    if (keys.length === 1) {
      const raw = url.searchParams.get('days');
      if (!/^\d{1,3}$/.test(raw)) return reply({ error: 'days must be a whole number' }, 400);
      days = Number(raw);
      if (days < 1 || days > BULK_MAX_DAYS) return reply({ error: `days must be between 1 and ${BULK_MAX_DAYS}` }, 400);
    }
    const ip = request.headers.get('CF-Connecting-IP');
    if (!ip || typeof env.ACCOUNT_LIMIT?.limit !== 'function') return reply({ error: 'Fund rate limiter unavailable' }, 503);
    try {
      if (!(await env.ACCOUNT_LIMIT.limit({ key: 'public-funds-bulk:' + ip }))?.success) return reply({ error: 'Too many requests' }, 429);
    } catch { return reply({ error: 'Fund rate limiter unavailable' }, 503); }
    if (typeof env.DB?.prepare !== 'function' || typeof env.DB?.batch !== 'function') return reply({ error: 'Fund database unavailable' }, 503);
    const at = now(), seconds = Math.floor(at / 1000), today = nzDate(at), from = shiftDate(today, -(days - 1));
    let states, windowRows, latest, readAt;
    try {
      const data = await load(env.DB, at);
      [states, windowRows, latest] = data.rows; readAt = data.at;
    } catch { return reply({ error: 'Fund database unavailable', cache: { storage: 'd1', state: 'unavailable' } }, 503); }
    const stateById = new Map(states.map(row => [row.series_id, row]));
    const latestById = new Map(latest.map(row => [row.series_id, row.latest]));
    const rowsById = new Map();
    for (const row of windowRows) {
      if (row.as_of_date < from) continue;
      if (!rowsById.has(row.series_id)) rowsById.set(row.series_id, []);
      rowsById.get(row.series_id).push({ asOfDate: row.as_of_date, price: row.price });
    }
    const series = DOWNLOAD_EVIDENCE.map(({ seriesId }) => {
      const state = stateById.get(seriesId), latestAsOfDate = latestById.get(seriesId) ?? null;
      if (!state?.fetched_at || !latestAsOfDate) return { seriesId, status: 'missing', currency: 'NZD', fetchedAt: null, latestAsOfDate: null, rows: [] };
      return {
        seriesId, status: state.fresh_until > seconds ? 'ok' : 'stale', currency: 'NZD',
        fetchedAt: state.fetched_at, latestAsOfDate, rows: rowsById.get(seriesId) ?? []
      };
    });
    return reply({
      schemaVersion: 1, days, window: { from, to: today, timeZone: 'Pacific/Auckland' },
      generatedAt: new Date(readAt).toISOString(), cache: { storage: 'd1', refresh: 'none' }, series, notice: NOTICE
    }, 200, { 'Cache-Control': 'public, max-age=300' });
  };
}
