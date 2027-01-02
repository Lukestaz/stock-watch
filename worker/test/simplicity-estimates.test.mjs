import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { ESTIMATED, createEstimatesRoute, summarise } from '../src/simplicity-estimates.mjs';
import { createAccountWorker } from '../src/account-runtime.mjs';
import { ESTIMATES_CRON, EstimatesRunner, INSERT, accurate, lastEstimatesRun, runEstimates, todayNZ } from '../src/simplicity-estimates-run.mjs';
import { ETFS } from '../src/simplicity-nowcast.mjs';
const id = 'simplicity:kiwisaver:high-growth', origin = 'https://app.example', now = Date.UTC(2026, 11, 29, 11, 0);
const row = (date, extra = {}) => ({ series: id, date, baseDate: '2026-12-22', until: '2026-12-24', method: 'ridge-1', madeAt: 1000, lag: 0, basePrice: 1, price: 1.01, low: 1, high: 1.02, tests: 200, averageError: .002, noChangeError: .007, ...extra });
function database(t) {
  const dir = mkdtempSync(join(tmpdir(), 'estimates-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const bridge = new URL('../../tests/schema/sqlite_d1_bridge.py', import.meta.url).pathname;
  const call = (mode, statements = []) => { const r = spawnSync('python3', [bridge, join(dir, 'db'), mode], { input: JSON.stringify(statements), encoding: 'utf8' }); if (r.status) throw Error(r.stderr); return JSON.parse(r.stdout); };
  call('init');
  const run = (sql, ...args) => call('batch', [{ sql, args }])[0].results;
  return { run, add: rows => run(INSERT, JSON.stringify(rows)), prepare: sql => ({ bind: (...args) => ({ sql, args }) }), batch: async s => call('batch', s) };
}
const env = db => ({ SIMPLICITY_READ_ONLY: 'true', APP_ORIGIN: origin, DB: db, ACCOUNT_LIMIT: { limit: async () => ({ success: true }) } });
const request = (series = id, options = {}) => new Request(origin + '/api/v1/estimates?series=' + series, { ...options, headers: { 'CF-Connecting-IP': '192.0.2.1', ...options.headers } });
const route = createEstimatesRoute({ now: () => now });

test('stored estimates are never replaced, edited or removed', t => {
  const db = database(t); db.add([row('2026-12-23')]); db.add([row('2026-12-23', { price: 1.015, madeAt: 2000 }), row('2026-12-24')]);
  assert.deepEqual(db.run('SELECT for_date,price,made_at FROM simplicity_estimates ORDER BY for_date'), [{ for_date: '2026-12-23', price: 1.01, made_at: 1000 }, { for_date: '2026-12-24', price: 1.01, made_at: 1000 }]);
  assert.throws(() => db.run('UPDATE simplicity_estimates SET price=2'), /append only/); assert.throws(() => db.run('DELETE FROM simplicity_estimates'), /append only/);
  for (const bad of [{ baseDate: '2026-12-25' }, { low: 1.5 }, { lag: 3 }, { price: null }]) assert.throws(() => db.add([row('2026-12-25', bad)]), /constraint/i);
});
test('serves unpublished days apart from the scored record', async t => {
  const db = database(t);
  db.run('INSERT INTO simplicity_fetch_state(series_id) VALUES (?)', id);
  for (const [d, p] of [['2026-12-22', 1], ['2026-12-23', 1.03]]) db.run('INSERT INTO simplicity_observations VALUES (?,?,?)', id, d, p);
  db.add([row('2026-12-23', { lag: 1, until: '2026-12-22', price: 1, low: .9, high: 1.1 }), row('2026-12-23', { until: '2026-12-23' }), row('2026-12-24'), row('2026-12-24', { baseDate: '2026-12-23', price: 1.015 }), row('2026-12-29', { lag: 1, baseDate: '2026-12-23', until: '2026-12-28' })]);
  const response = await route(request(), env(db)), body = await response.json();
  assert.equal(response.status, 200); assert.equal(response.headers.get('Cache-Control'), 'no-store'); assert.deepEqual(body.notice, { official: false, executableSwitchPrice: false });
  assert.deepEqual(body.estimates.map(e => [e.date, e.price, e.beforeClose]), [['2026-12-24', 1.015, false], ['2026-12-29', 1.01, true]]);
  assert.deepEqual(body.track.recent.map(r => [r.date, r.estimate, r.official]), [['2026-12-23', 1.01, 1.03]]);
  assert.equal(body.track.afterClose.count, 1); assert.equal(body.track.afterClose.inside, 0); assert.equal(body.track.beforeClose.inside, 1);
  assert.ok(Math.abs(body.track.afterClose.averageMiss - .02 / 1.03) < 1e-12); assert.ok(Math.abs(body.track.afterClose.noChangeMiss - .03 / 1.03) < 1e-12);
});
test('no estimates yet is an empty record, not an error', () => assert.deepEqual(summarise([], []), { estimates: [], track: { afterClose: { count: 0 }, beforeClose: { count: 0 }, recent: [] } }));
test('refuses other origins, methods, funds and callers', async () => {
  const e = env({ prepare() { throw Error('no table'); } });
  assert.equal((await route(request(), { ...e, SIMPLICITY_READ_ONLY: 'false' })).status, 404);
  assert.equal((await route(request(id, { headers: { Origin: 'https://other.example' } }), e)).status, 403);
  assert.equal((await route(request(id, { method: 'POST' }), e)).status, 405);
  assert.equal((await route(request('simplicity:investment:nz-share'), e)).status, 400);
  assert.equal((await route(request(), { ...e, ACCOUNT_LIMIT: { limit: async () => ({ success: false }) } })).status, 429);
  assert.equal((await route(request(), e)).status, 503);
  const seen = []; await createAccountWorker({ estimates: async r => { seen.push(r.url); return new Response(); } }).fetch(request(), {}); assert.equal(seen.length, 1);
});
test('accuracy limits and the New Zealand date', () => {
  assert.ok(accurate({ lag: 0, averageError: .6, noChangeError: 1 })); assert.ok(!accurate({ lag: 0, averageError: .61, noChangeError: 1 }));
  assert.ok(accurate({ lag: 1, averageError: 1.1, noChangeError: 1 })); assert.ok(!accurate({ lag: 2, averageError: 1.2, noChangeError: 1 }));
  assert.equal(todayNZ(Date.UTC(2026, 11, 28, 10, 59)), '2026-12-28'); assert.equal(todayNZ(Date.UTC(2026, 11, 28, 11, 1)), '2026-12-29');
});
test('the page and the server agree on which funds have estimates', () => {
  const page = readFileSync(new URL('../../site/simplicity.js', import.meta.url), 'utf8'), none = new RegExp(page.match(/NO_ESTIMATE = \/(.+)\/;/)[1]);
  const catalogue = JSON.parse(page.match(/catalogue = (\{.+\});/)[1].replaceAll("'", '"').replace(/(kiwisaver|investment):\[/g, '"$1":['));
  const all = Object.entries(catalogue).flatMap(([scheme, funds]) => funds.map(([slug]) => `simplicity:${scheme}:${slug}`));
  assert.equal(all.length, 16); assert.deepEqual(all.filter(s => !none.test(s)), ESTIMATED);
});

// A stand-in for the Durable Object binding, the price Worker, the exchange rate service and the fund route.
const dates = []; for (let t = Date.UTC(2026, 11, 24); dates.length < 420; t -= 864e5) if (![0, 6].includes(new Date(t).getUTCDay())) dates.unshift(new Date(t).toISOString().slice(0, 10));
const level = (i, k) => 100 * Math.exp(.05 * Math.sin(i * (.7 + k * .31) + k) + .03 * Math.sin(i * (1.9 + k * .17)));
const history = dates.slice(0, -2).map((asOfDate, i) => ({ asOfDate, price: 1.5 * Math.exp(.6 * Math.log(level(i, 0) / 100)) }));
function job(db, { broken = [], prices = true } = {}) {
  const kept = new Map(), seen = { prices: 0, rates: 0 }, opened = new Set(), e = env(db);
  e.PRICES = { fetch: async r => { seen.prices++; const symbol = new URL(r.url).searchParams.get('symbol'), k = ETFS.indexOf(symbol); return prices ? Response.json({ symbol, historyDataCutoff: '2026-12-25T01:00:00Z', history: dates.map((d, i) => ({ t: d, c: level(i, k) })) }) : new Response('', { status: 503 }); } };
  const runner = new EstimatesRunner({ storage: { get: async k => kept.get(k), put: async (k, v) => { kept.set(k, structuredClone(v)); } } }, e, {
    clock: () => now, wait: 0,
    fetcher: async url => { seen.rates++; assert.ok(url.startsWith('https://api.frankfurter.dev/')); return Response.json({ base: 'NZD', rates: Object.fromEntries(dates.map((d, i) => [d, { USD: level(i, 6), EUR: level(i, 7), JPY: level(i, 8) }])) }); },
    fund: async (r, local) => { const seriesId = new URL(r.url).searchParams.get('series'); opened.add(seriesId); assert.ok((await local.ACCOUNT_LIMIT.limit()).success); return broken.includes(seriesId) ? new Response('', { status: 503 }) : Response.json({ snapshot: { seriesId, freshness: 'unchecked' }, cache: { state: 'cached' }, history }); }
  });
  e.ESTIMATES = { idFromName: name => name, get: () => ({ fetch: (url, init) => runner.fetch(new Request(url, init)) }) };
  return { e, seen, opened };
}
const stored = t => { const db = database(t); return Object.assign(db, { prepare: sql => ({ bind: (...args) => ({ sql, args, run: async () => { const count = () => db.run('SELECT count(*) AS n FROM simplicity_estimates')[0].n, before = count(); db.run(sql, ...args); return { meta: { changes: count() - before } }; } }) }) }); };

test('the app makes and stores estimates itself, and a repeat run adds nothing', async t => {
  const db = stored(t), { e, seen } = job(db);
  assert.equal(await lastEstimatesRun(e), null);
  const first = await runEstimates(e);
  assert.deepEqual(first, { at: new Date(now).toISOString(), marketUntil: '2026-12-24', estimates: 24, added: 24, failed: 0, status: 'ok', refreshFailed: 0 });
  assert.deepEqual(seen, { prices: 6, rates: 1 });
  assert.deepEqual(db.run('SELECT DISTINCT for_date,lag FROM simplicity_estimates ORDER BY 1'), [{ for_date: '2026-12-23', lag: 0 }, { for_date: '2026-12-24', lag: 0 }]);
  assert.equal((await runEstimates(e)).added, 0);
  assert.equal((await lastEstimatesRun(e)).estimates, 24);
  const response = await createAccountWorker().fetch(new Request(origin + '/api/v1/estimates/last-run', { headers: { 'CF-Connecting-IP': '192.0.2.1' } }), e);
  assert.equal(response.status, 200); assert.equal((await response.json()).lastRun.status, 'ok');
});
test('one failing fund does not stop the rest, and a failed run is reported', async t => {
  const partial = await runEstimates(job(stored(t), { broken: [id] }).e);
  assert.equal(partial.status, 'partial'); assert.equal(partial.failed, 1); assert.equal(partial.added, 22);
  const { e } = job(stored(t), { prices: false });
  assert.equal((await runEstimates(e)).status, 'failed'); assert.equal((await lastEstimatesRun(e)).status, 'failed');
  assert.deepEqual(await runEstimates({ ...e, SIMPLICITY_READ_ONLY: 'false' }), { status: 'disabled' });
});
test('the four funds without estimates are refreshed too, even when estimates fail', async t => {
  const { e, opened } = job(stored(t)); await runEstimates(e); assert.equal(opened.size, 16);
  const down = job(stored(t), { prices: false }); await runEstimates(down.e);
  assert.deepEqual([...down.opened], ['simplicity:kiwisaver:defensive', 'simplicity:investment:nz-share', 'simplicity:investment:nz-bond', 'simplicity:investment:nz-cash']);
  const one = await runEstimates(job(stored(t), { broken: ['simplicity:investment:nz-bond'] }).e);
  assert.equal(one.status, 'partial'); assert.equal(one.refreshFailed, 1); assert.equal(one.failed, 0); assert.equal(one.added, 24);
});
test('each timer runs only its own job, on the days intended', async () => {
  const ran = [], worker = createAccountWorker({ estimate: async () => { ran.push('estimates'); return { status: 'ok' }; }, friendsLoader: async () => ({ createFriendsRuntime: async () => ({ ready: true, scheduled: async () => { ran.push('alerts'); return { status: 'ok' }; } }) }) });
  const e = { ACCOUNTS_ENABLED: 'true', FRIENDS_ALERTS_ENABLED: 'true', FRIENDS_SCHEDULE_ENABLED: 'true' };
  const config = readFileSync(new URL('../../.github/workflows/deploy-app.yml', import.meta.url), 'utf8'), crons = JSON.parse(config.match(/'crons':(\[.+?\])/)[1].replaceAll("'", '"'));
  assert.equal(crons.length, 2); assert.equal(crons[1], ESTIMATES_CRON);
  for (const cron of crons) await worker.scheduled({ cron }, e);
  assert.deepEqual(ran, ['alerts', 'estimates']);
  // Cloudflare counts Sunday as 1, so a numeric 1-5 would skip every Friday.
  for (const cron of crons) assert.match(cron.split(' ')[4], /^(\*|[a-z]{3}-[a-z]{3})$/); assert.equal(crons[0].split(' ')[4], 'mon-fri');
});
