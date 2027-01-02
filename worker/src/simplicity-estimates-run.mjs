// Works out estimates of unpublished fund prices and stores any new ones. Existing rows are never changed.
// The app runs this on a Cloudflare timer. scripts/simplicity-estimates.mjs runs the same code by hand or as a backup.
import { ESTIMATED } from './simplicity-estimates.mjs';
import { METHOD, estimatePrices, loadMarket } from './simplicity-nowcast.mjs';
import { createSimplicityRoute } from './simplicity-route.mjs';
import { DOWNLOAD_EVIDENCE } from './simplicity-feed-health.mjs';
import { alertRecord } from './account-alert-health.mjs';

// 21:40 UTC is just after US closing prices refresh. 11:40 and 13:40 pick up a new NZ day.
// Funds with no estimate. The job opens them too, so their stored prices do not wait for a visitor.
export const REFRESH_ONLY = DOWNLOAD_EVIDENCE.map(f => f.seriesId).filter(id => !ESTIMATED.includes(id));
export const ESTIMATES_CRON = '40 1-23/2 * * *';
export const INSERT = `INSERT INTO simplicity_estimates(series_id,for_date,base_date,market_until,method,made_at,lag,base_price,price,low,high,tests,average_error,no_change_error)
SELECT json_extract(value,'$.series'),json_extract(value,'$.date'),json_extract(value,'$.baseDate'),json_extract(value,'$.until'),json_extract(value,'$.method'),json_extract(value,'$.madeAt'),json_extract(value,'$.lag'),json_extract(value,'$.basePrice'),json_extract(value,'$.price'),json_extract(value,'$.low'),json_extract(value,'$.high'),json_extract(value,'$.tests'),json_extract(value,'$.averageError'),json_extract(value,'$.noChangeError')
FROM json_each(?) WHERE true ON CONFLICT DO NOTHING`;
export const todayNZ = now => new Intl.DateTimeFormat('en-CA', { timeZone: 'Pacific/Auckland', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now));

// After the US close an estimate must miss by at most 60% of the no-change miss.
// Before it, the estimate is mostly the last one carried forward, so it only has to do about as well as no change.
export const accurate = e => e.averageError <= (e.lag ? 1.1 : .6) * e.noChangeError;
export function estimatesFor(series, history, market, now) {
  const last = history.at(-1);
  return estimatePrices(history, market, todayNZ(now)).filter(accurate).map(e => ({ series, ...e, baseDate: last.asOfDate, basePrice: last.price, until: market.until, method: METHOD, madeAt: Math.floor(now / 1000) }));
}
export const retrying = (get, wait = 5000) => async url => {
  for (let attempt = 1; ; attempt++) {
    const response = await get(url).catch(() => null);
    if (response?.ok) return response;
    if (attempt === 3) throw Error('Unavailable: ' + new URL(url).pathname + ' ' + (response?.status || 'network'));
    await new Promise(resolve => setTimeout(resolve, wait * attempt));
  }
};
// market takes a URL, fund takes a series, and both return a Response. One failing fund never stops the others.
export async function makeEstimates({ market: request, fund: readFund, now }) {
  const market = await loadMarket(request), rows = [], failed = [];
  for (const series of ESTIMATED) try {
    const fund = await (await readFund(series)).json();
    if (fund.snapshot?.seriesId !== series || fund.cache?.state === 'stale' || fund.snapshot.freshness === 'stale') throw Error('Official prices are stale');
    rows.push(...estimatesFor(series, fund.history, market, now));
  } catch (error) { failed.push(series + ' ' + error.message); }
  return { until: market.until, rows, failed };
}

// A Durable Object, because the sums take about a second and Cloudflare's free plan allows a timer only 10 ms.
// It keeps the outcome of the last run and nothing else. A second object of the same class, named 'alerts', keeps the
// outcome of the last alert check (account-alert-health.mjs). Never remove or rename this class without a Cloudflare
// migration: a deployed version that lacks it is refused.
export class EstimatesRunner {
  constructor(state, env, { fund = createSimplicityRoute(), fetcher = (url, init) => fetch(url, init), clock = () => Date.now(), wait } = {}) {
    Object.assign(this, { state, env, fund, fetcher, clock, wait });
  }
  async fetch(request) {
    if (new URL(request.url).pathname === '/alerts') return alertRecord(this.state.storage, request);
    if (request.method !== 'POST') return Response.json(await this.state.storage.get('last') ?? null);
    const { env } = this, now = this.clock(), last = { at: new Date(now).toISOString() };
    // The app's own fund route keeps its cache and refresh rules. Its per-visitor limit does not apply here.
    const local = { ...env, ACCOUNT_LIMIT: { limit: async () => ({ success: true }) } };
    const read = retrying(url => this.fund(new Request(url, { headers: { 'CF-Connecting-IP': 'estimates' } }), local), this.wait);
    const readFund = series => read(env.APP_ORIGIN + '/api/v1/fund?series=' + encodeURIComponent(series));
    try {
      const result = await makeEstimates({
        now,
        market: retrying(url => url.startsWith('https://stock-watch-prices.')
          ? env.PRICES.fetch(new Request(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(30000) }))
          : this.fetcher(url, { signal: AbortSignal.timeout(30000) }), this.wait),
        fund: readFund
      });
      Object.assign(last, { marketUntil: result.until, estimates: result.rows.length, added: 0, failed: result.failed.length });
      if (result.rows.length) last.added = (await env.DB.prepare(INSERT).bind(JSON.stringify(result.rows)).run()).meta.changes;
      last.status = result.failed.length ? 'partial' : 'ok';
      for (const line of result.failed) console.log('estimates: ' + line);
    } catch (error) { last.status = 'failed'; console.log('estimates: ' + error.message); }
    last.refreshFailed = 0;
    for (const series of REFRESH_ONLY) try { await readFund(series); }
      catch (error) { last.refreshFailed++; console.log('refresh: ' + series + ' ' + error.message); }
    if (last.refreshFailed && last.status === 'ok') last.status = 'partial';
    await this.state.storage.put('last', last);
    return Response.json(last);
  }
}
const runner = env => env.ESTIMATES.get(env.ESTIMATES.idFromName('estimates'));
export async function runEstimates(env) {
  if (env.SIMPLICITY_READ_ONLY !== 'true' || !env.ESTIMATES) return { status: 'disabled' };
  const last = await (await runner(env).fetch('https://estimates/', { method: 'POST' })).json();
  console.log(JSON.stringify({ event: 'estimates', ...last }));
  return last;
}
export const lastEstimatesRun = async env => (await runner(env).fetch('https://estimates/')).json();
