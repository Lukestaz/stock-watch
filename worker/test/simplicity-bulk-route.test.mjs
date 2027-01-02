import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createSimplicityBulkRoute, shiftDate, nzDate } from '../src/simplicity-bulk.mjs';
import { createSimplicityStore } from '../src/simplicity-store.mjs';
import { createAccountWorker } from '../src/account-runtime.mjs';
import { DOWNLOAD_EVIDENCE } from '../src/simplicity-feed-health.mjs';

const NOW = Date.parse('2026-11-07T10:00:00Z');
const kiwi = DOWNLOAD_EVIDENCE.find(item => item.seriesId.includes(':kiwisaver:')).seriesId;
const invest = DOWNLOAD_EVIDENCE.find(item => item.seriesId.includes(':investment:')).seriesId;
const request = (query = '', init = {}) => new Request('https://app.example/api/public/v1/funds' + query, { ...init, headers: { 'CF-Connecting-IP': '192.0.2.1', ...init.headers } });

function fixture(t, now = NOW) {
  const dir = mkdtempSync(join(tmpdir(), 'simplicity-bulk-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'test.sqlite');
  const bridge = new URL('../../tests/schema/simplicity_bridge.py', import.meta.url);
  function call(mode, statements = []) {
    const result = spawnSync('python3', [bridge.pathname, file, mode], { input: JSON.stringify(statements), encoding: 'utf8' });
    if (result.status !== 0) throw Error(result.stderr);
    return JSON.parse(result.stdout);
  }
  call('init');
  const counts = { batches: 0 };
  const db = { prepare: sql => ({ bind: (...args) => ({ sql, args }) }), batch: async statements => { counts.batches++; return call('batch', statements); } };
  const keys = [];
  const env = { DB: db, SIMPLICITY_READ_ONLY: 'true', ACCOUNT_LIMIT: { limit: async ({ key }) => { keys.push(key); return { success: true }; } } };
  const seed = async (seriesId, rows, at = Math.floor(now / 1000), fetchedAt = new Date(at * 1000).toISOString()) => {
    const store = createSimplicityStore(db);
    assert.equal(await store.claim(seriesId, 'seed-' + seriesId, at), true);
    assert.equal(await store.save(seriesId, 'seed-' + seriesId, at, { seriesId, fetchedAt, history: rows.map(([asOfDate, price]) => ({ seriesId, asOfDate, price, currency: 'NZD' })) }), true);
  };
  const state = () => call('batch', [{ sql: 'SELECT series_id,fetched_at,fresh_until FROM simplicity_fetch_state ORDER BY series_id', args: [] }])[0].results;
  return { env, keys, counts, seed, state, handler: (options = {}) => createSimplicityBulkRoute({ now: () => now, ...options }) };
}

test('date helpers use NZ calendar days', () => {
  assert.equal(nzDate(Date.parse('2026-11-07T10:00:00Z')), '2026-11-07');
  assert.equal(nzDate(Date.parse('2026-11-07T12:00:00Z')), '2026-11-08');
  assert.equal(shiftDate('2026-11-08', -29), '2026-10-10');
  assert.equal(shiftDate('2026-03-01', -1), '2026-02-28');
});

test('bulk route returns every catalogue series, keeps identities distinct, and reads D1 once without refresh', async t => {
  const f = fixture(t);
  await f.seed(kiwi, [['2026-09-01', 1.1], ['2026-10-20', 1.2], ['2026-11-04', 1.3]]);
  await f.seed(invest, [['2026-11-03', 2.5]], Math.floor(NOW / 1000) - 7200);
  const before = JSON.stringify(f.state());
  f.counts.batches = 0;
  const response = await f.handler()(request(undefined, { headers: { Origin: 'https://other.example', Cookie: 'session=abc' } }), f.env);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), '*');
  assert.equal(response.headers.get('Set-Cookie'), null);
  assert.equal(response.headers.get('Cache-Control'), 'public, max-age=300');
  const body = await response.json();
  assert.equal(body.days, 30);
  assert.deepEqual(body.window, { from: '2026-10-09', to: '2026-11-07', timeZone: 'Pacific/Auckland' });
  assert.deepEqual(body.cache, { storage: 'd1', refresh: 'none' });
  assert.deepEqual(body.notice, { officialObservationsOnly: true, executableSwitchPrice: false, identityVerified: false });
  assert.equal(body.series.length, DOWNLOAD_EVIDENCE.length);
  assert.deepEqual(body.series.map(item => item.seriesId), DOWNLOAD_EVIDENCE.map(item => item.seriesId));
  const byId = Object.fromEntries(body.series.map(item => [item.seriesId, item]));
  assert.equal(byId[kiwi].status, 'ok');
  assert.deepEqual(byId[kiwi].rows, [{ asOfDate: '2026-10-20', price: 1.2 }, { asOfDate: '2026-11-04', price: 1.3 }]);
  assert.equal(byId[kiwi].latestAsOfDate, '2026-11-04');
  assert.equal(byId[invest].status, 'stale');
  assert.deepEqual(byId[invest].rows, [{ asOfDate: '2026-11-03', price: 2.5 }]);
  const missing = body.series.filter(item => item.status === 'missing');
  assert.equal(missing.length, DOWNLOAD_EVIDENCE.length - 2);
  assert.ok(missing.every(item => item.rows.length === 0 && item.fetchedAt === null && item.latestAsOfDate === null));
  assert.equal(f.counts.batches, 1);
  assert.deepEqual(f.keys, ['public-funds-bulk:192.0.2.1']);
  assert.equal(JSON.stringify(f.state()), before);
});

test('days selects the window, keeps latest date outside it, and rejects invalid values', async t => {
  const f = fixture(t), handler = f.handler();
  await f.seed(kiwi, [['2026-09-01', 1.1], ['2026-10-20', 1.2], ['2026-11-04', 1.3]]);
  const read = async query => (await (await handler(request(query), f.env)).json()).series.find(item => item.seriesId === kiwi);
  assert.deepEqual((await read('?days=7')).rows, [{ asOfDate: '2026-11-04', price: 1.3 }]);
  assert.equal((await read('?days=90')).rows.length, 3);
  const narrow = await read('?days=1');
  assert.deepEqual(narrow.rows, []);
  assert.equal(narrow.latestAsOfDate, '2026-11-04');
  assert.equal(narrow.status, 'ok');
  for (const query of ['?days=0', '?days=91', '?days=1.5', '?days=-1', '?days=abc', '?days=', '?days=1&days=2', '?series=' + encodeURIComponent(kiwi), '?x=1']) {
    const response = await handler(request(query), f.env);
    assert.equal(response.status, 400, query);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
  }
});

test('window follows the NZ calendar date, not the UTC date', async t => {
  const f = fixture(t, Date.parse('2026-11-07T12:00:00Z'));
  await f.seed(kiwi, [['2026-11-07', 1.2]]);
  const handler = f.handler();
  const one = await (await handler(request('?days=1'), f.env)).json();
  assert.equal(one.window.to, '2026-11-08');
  assert.deepEqual(one.series.find(item => item.seriesId === kiwi).rows, []);
  const two = await (await handler(request('?days=2'), f.env)).json();
  assert.deepEqual(two.series.find(item => item.seriesId === kiwi).rows, [{ asOfDate: '2026-11-07', price: 1.2 }]);
});

test('bulk route handles OPTIONS, methods, disabled flag, limiter and database failures without public caching', async t => {
  const f = fixture(t), handler = f.handler();
  const preflight = await handler(request('', { method: 'OPTIONS' }), f.env);
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('Access-Control-Allow-Methods'), 'GET, OPTIONS');
  assert.equal((await handler(request('', { method: 'POST' }), f.env)).status, 405);
  assert.equal((await handler(request(), { ...f.env, SIMPLICITY_READ_ONLY: 'false' })).status, 404);
  const limited = await handler(request(), { ...f.env, ACCOUNT_LIMIT: { limit: async () => ({ success: false }) } });
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get('Cache-Control'), 'no-store');
  assert.equal((await handler(request(), { ...f.env, ACCOUNT_LIMIT: null })).status, 503);
  assert.equal((await handler(request(), { ...f.env, ACCOUNT_LIMIT: { limit: async () => { throw Error('down'); } } })).status, 503);
  const noIp = await handler(new Request('https://app.example/api/public/v1/funds'), f.env);
  assert.equal(noIp.status, 503);
  const noDb = await handler(request(), { ...f.env, DB: null });
  assert.equal(noDb.status, 503);
  assert.equal(noDb.headers.get('Cache-Control'), 'no-store');
  const broken = await handler(request(), { ...f.env, DB: { prepare: f.env.DB.prepare, batch: async () => { throw Error('d1 down'); } } });
  assert.equal(broken.status, 503);
  assert.equal(broken.headers.get('Cache-Control'), 'no-store');
  const failed = await handler(request(), { ...f.env, DB: { prepare: f.env.DB.prepare, batch: async () => [{ success: false, results: [] }, { success: true, results: [] }, { success: true, results: [] }] } });
  assert.equal(failed.status, 503);
});

test('runtime routes the bulk path to its own handler', async () => {
  const worker = createAccountWorker({ fund: async () => new Response('private'), publicFund: async () => new Response('public'), bulkFund: async () => new Response('bulk') });
  const get = path => worker.fetch(new Request('https://app.example' + path), {}, {});
  assert.equal(await (await get('/api/v1/fund')).text(), 'private');
  assert.equal(await (await get('/api/public/v1/fund')).text(), 'public');
  assert.equal(await (await get('/api/public/v1/funds')).text(), 'bulk');
});

// Each full scan read about 22,000 rows, so about 110 calls used up D1's free daily reads.
test('bulk queries search per series instead of scanning every price', async t => {
  const f = fixture(t), sql = [];
  const db = { ...f.env.DB, batch: async statements => { sql.push(...statements); return f.env.DB.batch(statements); } };
  assert.equal((await f.handler()(request(), { ...f.env, DB: db })).status, 200);
  for (const statement of sql) for (const { detail } of (await f.env.DB.batch([{ ...statement, sql: 'EXPLAIN QUERY PLAN ' + statement.sql }]))[0].results) assert.doesNotMatch(detail, /^SCAN (o|simplicity_observations)\b/);
});
test('repeat bulk calls inside the reuse window share one database read for any days value', async t => {
  let now = NOW; const f = fixture(t);
  await f.seed(kiwi, [['2026-09-01', 1.1], ['2026-11-04', 1.3]]); f.counts.batches = 0;
  const handler = f.handler({ now: () => now, reuseSeconds: 300 });
  const rows = async query => (await (await handler(request(query), f.env)).json()).series.find(item => item.seriesId === kiwi).rows.length;
  assert.equal(await rows('?days=7'), 1); assert.equal(await rows('?days=90'), 2); assert.equal(f.counts.batches, 1);
  now += 300000; assert.equal(await rows(''), 1); assert.equal(f.counts.batches, 2);
});
