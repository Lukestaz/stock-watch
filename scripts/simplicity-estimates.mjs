// Works out estimates of unpublished fund prices and stores any new ones. Existing rows are never changed.
// Run with --dry-run to print them instead. Logs hold counts and dates only, because this repository is public.
import { ESTIMATED } from '../worker/src/simplicity-estimates.mjs';
import { METHOD, estimatePrices, loadMarket } from './simplicity-nowcast.mjs';

const APP = 'https://stock-watch-app.lukestaz.workers.dev', ACCOUNT = 'c4814713eafd41ae857b9a8097610df6', DATABASE = '4cb54afc-8f2d-4f62-8b6b-7d59f343b938';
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
async function read(url, options) {
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(url, { ...options, signal: AbortSignal.timeout(30000) }).catch(() => null);
    if (response?.ok) return response;
    if (attempt === 3) throw Error('Unavailable: ' + new URL(url).pathname + ' ' + (response?.status || 'network'));
    await new Promise(resolve => setTimeout(resolve, 5000 * attempt));
  }
}
async function store(rows) {
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/d1/database/${DATABASE}/query`, { method: 'POST', headers: { Authorization: 'Bearer ' + process.env.CLOUDFLARE_API_TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ sql: INSERT, params: [JSON.stringify(rows)] }), signal: AbortSignal.timeout(30000) });
  const body = await response.json().catch(() => null);
  if (!response.ok || body?.success !== true || body.result?.[0]?.success !== true) throw Error('Estimates were not stored, HTTP ' + response.status);
  return body.result[0].meta.changes;
}
async function main() {
  const dry = process.argv.includes('--dry-run'), now = Date.now(), market = await loadMarket(read), rows = [];
  let failed = 0;
  for (const series of ESTIMATED) try {
    const fund = await (await read(APP + '/api/v1/fund?series=' + encodeURIComponent(series))).json();
    if (fund.snapshot?.seriesId !== series || fund.cache?.state === 'stale' || fund.snapshot.freshness === 'stale') throw Error('Official prices are stale');
    rows.push(...estimatesFor(series, fund.history, market, now));
  } catch (error) { failed++; console.error(series, error.message); }
  const dates = [...new Set(rows.map(r => r.date))].sort();
  if (dry) console.table(rows.map(({ series, date, lag, baseDate, price, low, high }) => ({ series, date, lag, baseDate, price, low, high })));
  const added = dry || !rows.length ? 0 : await store(rows);
  console.log(`Market data to ${market.until}. ${rows.length} estimates for ${dates.join(', ') || 'no dates'}. ${added} new. ${failed} of ${ESTIMATED.length} funds failed.`);
  if (failed) process.exitCode = 1;
}
if (process.argv[1] && import.meta.url === new URL('file://' + process.argv[1]).href) await main();
