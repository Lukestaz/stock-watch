import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {createAlpacaObservationSource} from '../src/account-friends-runtime.mjs';
import {createGmailFriendsDispatcher} from '../src/account-gmail-friends-dispatcher.mjs';
import {createD1VerificationControls} from '../src/account-verification-controls.mjs';
const src = new URL('../src/', import.meta.url);

// Node accepts redirect:'error' but the Workers runtime throws, which returned HTTP 500 in production.
test('Worker code never uses redirect:error, which the Workers runtime rejects', () => {
  for (const file of readdirSync(src).filter(name => name.endsWith('.mjs'))) {
    const code = readFileSync(new URL(file, src), 'utf8').split('\n').filter(line => !line.trim().startsWith('//')).join('\n');
    assert.doesNotMatch(code, /redirect\s*:\s*['"]error['"]/, file);
  }
});

test('the market source treats a redirect as a failure', async () => {
  const source = createAlpacaObservationSource({enabled: true, key: 'k', secret: 's', fetcher: async (url, init) => {
    assert.equal(init.redirect, 'manual');
    return new Response(null, {status: 302, headers: {Location: 'https://example.invalid/'}});
  }});
  await assert.rejects(source.bars({symbol: 'LUNR', after: 1, now: 1800000000}));
});

test('alert toggles do not use the small email registration allowance', async () => {
  const scopes = [];
  const db = {prepare: () => ({bind: (...args) => args}), batch: async ([args]) => {
    scopes.push([args[1], args.at(-1)]); return [{success: true, results: [{id: 'x'}]}];
  }};
  const controls = createD1VerificationControls({db, admissionKey: async () => 'edge', clock: () => 1800000000});
  await controls.limit(null, 'u', '/v1/alert-consent/email');
  await controls.limit(null, 'u', '/v1/alert-destination/email');
  assert.deepEqual(scopes, [['admission', 60], ['registration', 5]]);
  assert.equal(await controls.limit(null, '', '/v1/alert-consent/email'), false);
});

test('simultaneous price alerts are not held back by a per-user cooldown', async () => {
  const now = 1800000000, reservations = [];
  const row = {userId: 'u', symbol: 'LUNR', recipient: 'me@example.com', claimToken: 'c'};
  const db = {prepare: sql => ({bind: (...args) => ({sql, args})}), batch: async statements => statements.map(({sql, args}) => {
    if (!sql.includes('INSERT INTO verification_mail_reservations')) return {success: true, results: [row]};
    reservations.push(args); return {success: true, results: []};
  })};
  const dispatcher = createGmailFriendsDispatcher({enabled: true, db, connect: () => { throw Error('must not send'); },
    username: 'sender@gmail.com', appPassword: 'abcdefghijklmnop', clock: () => now});
  assert.equal((await dispatcher.run({limit: 1})).deferred, 1);
  assert.equal(reservations.length, 1);
  assert.equal(reservations[0].at(-1), now, 'cooldown must be zero');
  assert.ok(reservations[0].includes(5) && reservations[0].includes(10), 'minute and daily caps stay');
});
