import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createSimplicityRoute } from '../src/simplicity-route.mjs';
import { createAccountWorker } from '../src/account-runtime.mjs';
const id = 'simplicity:kiwisaver:high-growth';
const request = (query = `series=${encodeURIComponent(id)}`, init = {}) => new Request('https://app.example/api/public/v1/fund?' + query, { ...init, headers: { 'CF-Connecting-IP': '192.0.2.1', ...init.headers } });
const payload = () => ({ seriesId: id, fetchedAt: '2026-11-07T10:00:00Z', history: [{ seriesId: id, asOfDate: '2026-11-04', price: 1.2, currency: 'NZD' }] });
const snapshot = async result => ({ seriesId: result.seriesId, fetchedAt: result.fetchedAt, freshness: 'unchecked', alertEligible: false, identityVerified: false });
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'simplicity-public-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'test.sqlite');
  const bridge = new URL('../../tests/schema/simplicity_bridge.py', import.meta.url);
  function call(mode, statements = []) {
    const result = spawnSync('python3', [bridge.pathname, file, mode], { input: JSON.stringify(statements), encoding: 'utf8' });
    if (result.status !== 0) throw Error(result.stderr);
    return JSON.parse(result.stdout);
  }
  call('init');
  const db = { prepare: sql => ({ bind: (...args) => ({ sql, args }) }), batch: async statements => call('batch', statements) };
  const keys = [];
  let calls = 0, owners = 0;
  const env = { DB: db, SIMPLICITY_READ_ONLY: 'true', ACCOUNT_LIMIT: { limit: async ({ key }) => { keys.push(key); return { success: true }; } } };
  return { env, keys, calls: () => calls,
    make: (options = {}) => createSimplicityRoute({ open: true, snapshot, now: () => Date.parse('2026-11-07T10:00:00Z'), ownerId: () => `test-${++owners}`, load: async () => { calls++; return payload(); }, ...options }) };
}

test('public route serves any origin with CORS, notice and public cache only on success', async t => {
  const f = fixture(t), handler = f.make();
  const response = await handler(request(undefined, { headers: { Origin: 'https://other.example', 'Sec-Fetch-Site': 'cross-site', Cookie: 'session=abc' } }), f.env);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), '*');
  assert.equal(response.headers.get('Access-Control-Allow-Credentials'), null);
  assert.equal(response.headers.get('Set-Cookie'), null);
  assert.equal(response.headers.get('Cache-Control'), 'public, max-age=300');
  const value = await response.json();
  assert.equal(value.history[0].price, 1.2);
  assert.deepEqual(value.notice, { officialObservationsOnly: true, executableSwitchPrice: false, identityVerified: false });
  assert.deepEqual(f.keys, ['public-funds:192.0.2.1']);
});
test('public route handles OPTIONS and rejects other methods, bad series and disabled flag', async t => {
  const f = fixture(t), handler = f.make();
  const preflight = await handler(request(undefined, { method: 'OPTIONS' }), f.env);
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('Access-Control-Allow-Methods'), 'GET, OPTIONS');
  assert.equal((await handler(request(undefined, { method: 'POST' }), f.env)).status, 405);
  assert.equal((await handler(request('series=unknown'), f.env)).status, 400);
  assert.equal((await handler(request('series=x&series=y'), f.env)).status, 400);
  assert.equal((await handler(request(), { ...f.env, SIMPLICITY_READ_ONLY: 'false' })).status, 404);
  assert.equal(f.calls(), 0);
});
test('public route keeps limiter and D1 requirements, and errors are not publicly cached', async t => {
  const f = fixture(t), handler = f.make();
  const limited = await handler(request(), { ...f.env, ACCOUNT_LIMIT: { limit: async () => ({ success: false }) } });
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get('Cache-Control'), 'no-store');
  assert.equal((await handler(request(), { ...f.env, ACCOUNT_LIMIT: null })).status, 503);
  const noDb = await handler(request(), { ...f.env, DB: null });
  assert.equal(noDb.status, 503);
  assert.equal(noDb.headers.get('Cache-Control'), 'no-store');
  assert.equal(f.calls(), 0);
});
test('runtime sends the two paths to separate handlers', async () => {
  const worker = createAccountWorker({ fund: async () => new Response('private'), publicFund: async () => new Response('public') });
  const get = path => worker.fetch(new Request('https://app.example' + path), {}, {});
  assert.equal(await (await get('/api/v1/fund')).text(), 'private');
  assert.equal(await (await get('/api/public/v1/fund')).text(), 'public');
});
