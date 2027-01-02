import { DOWNLOAD_EVIDENCE } from './simplicity-feed-health.mjs';
import { createSimplicityStore } from './simplicity-store.mjs';

const BASE_HEADERS = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
const OPEN_HEADERS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Max-Age': '86400' };
const PUBLIC_NOTICE = { officialObservationsOnly: true, executableSwitchPrice: false, identityVerified: false };

const json = (body, status = 200, extra = {}) => Response.json(body, { status, headers: { ...BASE_HEADERS, ...extra } });
const loadDefault = async fund => {
  const { fetchSimplicityHistory } = await import('./simplicity-fetch.mjs');
  return fetchSimplicityHistory({ ...fund, verificationStatus: 'verified' });
};
const snapshotDefault = async (result, options) => {
  const { buildFundSnapshot } = await import('./simplicity-snapshot.mjs');
  return buildFundSnapshot(result, options);
};

// open=true builds the unauthenticated public variant: any origin, GET/OPTIONS only,
// no cookies or credentials, its own rate-limit key and short public caching on 200 only.
export function createSimplicityRoute({ load = loadDefault, snapshot = snapshotDefault, now = () => Date.now(), ownerId = () => crypto.randomUUID(), open = false, reuseSeconds = 0 } = {}) {
  // Answers kept in this Worker instance, so repeated requests do not reread a fund's whole history from D1.
  const kept = new Map();
  const reply = (body, status = 200) => json(body, status, open ? OPEN_HEADERS : {});
  const send = body => open
    ? json({ ...body, notice: PUBLIC_NOTICE }, 200, { ...OPEN_HEADERS, 'Cache-Control': 'public, max-age=300' })
    : json(body);
  // Never kept past the stored data's own freshness.
  const success = (body, row, seriesId) => {
    if (reuseSeconds) kept.set(seriesId, { body: { ...body, cache: { storage: 'd1', state: 'cached' } }, until: Math.min(seconds() + reuseSeconds, row.state.fresh_until) });
    return send(body);
  };
  const seconds = () => Math.floor(now() / 1000);
  const todayNZ = () => {
    const parts = new Intl.DateTimeFormat('en-NZ', {
      timeZone: 'Pacific/Auckland', year: 'numeric', month: '2-digit', day: '2-digit'
    }).formatToParts(new Date(now()));
    const part = type => parts.find(value => value.type === type).value;
    return `${part('year')}-${part('month')}-${part('day')}`;
  };
  async function value(row, seriesId) {
    if (!row.state?.fetched_at || !row.history.length || seconds() - row.state.checked_at > 604800) return null;
    return {
      snapshot: await snapshot({ seriesId, history: row.history, fetchedAt: row.state.fetched_at }, { todayNZ: todayNZ() }),
      history: row.history.map(item => ({ asOfDate: item.asOfDate, price: item.price }))
    };
  }
  async function unavailable(row, seriesId, reason) {
    const previous = await value(row, seriesId);
    return reply({ error: 'Fund data temporarily unavailable', cache: { storage: 'd1', state: previous ? 'stale' : 'unavailable', reason, retryAt: row.state?.retry_at || null }, lastSuccessful: previous }, 503);
  }
  return async function handle(request, env) {
    if (env.SIMPLICITY_READ_ONLY !== 'true') return reply({ error: 'Not found' }, 404);
    const url = new URL(request.url);
    if (open) {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...BASE_HEADERS, ...OPEN_HEADERS } });
    } else {
      const origin = request.headers.get('Origin');
      const site = request.headers.get('Sec-Fetch-Site');
      if (!env.APP_ORIGIN || url.origin !== env.APP_ORIGIN || (origin && origin !== env.APP_ORIGIN) || (site && site !== 'same-origin' && site !== 'none')) return reply({ error: 'Origin not allowed' }, 403);
    }
    if (request.method !== 'GET') return reply({ error: 'Method not allowed' }, 405);
    const keys = [...url.searchParams.keys()];
    if (keys.length !== 1 || keys[0] !== 'series') return reply({ error: 'One series parameter required' }, 400);
    const fund = DOWNLOAD_EVIDENCE.find(item => item.seriesId === url.searchParams.get('series'));
    if (!fund) return reply({ error: 'Unsupported fund series' }, 400);
    const ip = request.headers.get('CF-Connecting-IP');
    if (!ip || typeof env.ACCOUNT_LIMIT?.limit !== 'function') return reply({ error: 'Fund rate limiter unavailable' }, 503);
    try {
      if (!(await env.ACCOUNT_LIMIT.limit({ key: (open ? 'public-funds:' : 'funds:') + ip }))?.success) return reply({ error: 'Too many requests' }, 429);
    } catch { return reply({ error: 'Fund rate limiter unavailable' }, 503); }
    const recent = kept.get(fund.seriesId);
    if (recent?.until > seconds()) return send(recent.body);
    try {
      const store = createSimplicityStore(env.DB);
      let row = await store.read(fund.seriesId);
      if (row.state?.fresh_until > seconds()) {
        const existing = await value(row, fund.seriesId);
        if (existing) return success({ ...existing, cache: { storage: 'd1', state: 'cached' } }, row, fund.seriesId);
      }
      if (row.state?.retry_at > seconds()) return await unavailable(row, fund.seriesId, 'backoff');
      const owner = ownerId();
      if (!await store.claim(fund.seriesId, owner, seconds())) {
        row = await store.read(fund.seriesId);
        const existing = row.state?.fresh_until > seconds() ? await value(row, fund.seriesId) : null;
        return existing ? success({ ...existing, cache: { storage: 'd1', state: 'cached' } }, row, fund.seriesId) : await unavailable(row, fund.seriesId, 'refresh-in-progress');
      }
      let saved, result;
      try {
        result = await load(fund);
        const checked = await snapshot(result, { todayNZ: todayNZ() });
        if (checked.freshness === 'future-dated') throw Error('Future-dated feed');
        saved = await store.save(fund.seriesId, owner, seconds(), result, row.history);
      } catch {
        await store.fail(fund.seriesId, owner, seconds());
        return await unavailable(await store.read(fund.seriesId), fund.seriesId, 'refresh-failed');
      }
      // A successful save makes the stored history equal the download, so only the state row needs reading.
      row = saved
        ? { state: await store.readState(fund.seriesId), history: [...result.history].sort((a, b) => a.asOfDate.localeCompare(b.asOfDate)) }
        : await store.read(fund.seriesId);
      const stored = row.state?.fresh_until > seconds() ? await value(row, fund.seriesId) : null;
      return stored ? success({ ...stored, cache: { storage: 'd1', state: saved ? 'refreshed' : 'cached' } }, row, fund.seriesId) : await unavailable(row, fund.seriesId, 'lease-lost');
    } catch {
      return reply({ error: 'Fund database unavailable', cache: { storage: 'd1', state: 'unavailable' } }, 503);
    }
  };
}
