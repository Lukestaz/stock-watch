// Runs the app's estimates job from outside the app, by hand or as a backup. See worker/src/simplicity-estimates-run.mjs.
// Run with --dry-run to print them instead. Logs hold counts and dates only, because this repository is public.
import { ESTIMATED } from '../worker/src/simplicity-estimates.mjs';
import { INSERT, makeEstimates, retrying } from '../worker/src/simplicity-estimates-run.mjs';

const APP = 'https://stock-watch-app.lukestaz.workers.dev', ACCOUNT = 'c4814713eafd41ae857b9a8097610df6', DATABASE = '4cb54afc-8f2d-4f62-8b6b-7d59f343b938';
async function store(rows) {
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/d1/database/${DATABASE}/query`, { method: 'POST', headers: { Authorization: 'Bearer ' + process.env.CLOUDFLARE_API_TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ sql: INSERT, params: [JSON.stringify(rows)] }), signal: AbortSignal.timeout(30000) });
  const body = await response.json().catch(() => null);
  if (!response.ok || body?.success !== true || body.result?.[0]?.success !== true) throw Error('Estimates were not stored, HTTP ' + response.status);
  return body.result[0].meta.changes;
}
const dry = process.argv.includes('--dry-run'), read = retrying(url => fetch(url, { signal: AbortSignal.timeout(30000) }));
const { until, rows, failed } = await makeEstimates({ now: Date.now(), market: read, fund: series => read(APP + '/api/v1/fund?series=' + encodeURIComponent(series)) });
for (const line of failed) console.error(line);
if (dry) console.table(rows.map(({ series, date, lag, baseDate, price, low, high }) => ({ series, date, lag, baseDate, price, low, high })));
const added = dry || !rows.length ? 0 : await store(rows), dates = [...new Set(rows.map(r => r.date))].sort();
console.log(`Market data to ${until}. ${rows.length} estimates for ${dates.join(', ') || 'no dates'}. ${added} new. ${failed.length} of ${ESTIMATED.length} funds failed.`);
if (failed.length) process.exitCode = 1;
