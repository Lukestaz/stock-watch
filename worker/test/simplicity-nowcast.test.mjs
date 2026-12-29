import test from 'node:test';
import assert from 'node:assert/strict';
import { ETFS, buildMarket, estimatePrices, isFundDay, loadMarket } from '../../scripts/simplicity-nowcast.mjs';
const days = [];
for (let t = Date.UTC(2026, 10, 3); days.length < 420; t -= 864e5) if (![0, 6].includes(new Date(t).getUTCDay())) days.unshift(new Date(t).toISOString().slice(0, 10));
const level = (i, k) => 100 * Math.exp(.05 * Math.sin(i * (.7 + k * .31) + k) + .03 * Math.sin(i * (1.9 + k * .17)));
const stocks = (cutoff = '2026-11-04T01:00:00Z') => Object.fromEntries(ETFS.map((symbol, k) => [symbol, { symbol, historyDataCutoff: cutoff, history: days.map((d, i) => ({ t: d + 'T05:00:00Z', c: level(i, k) })) }]));
const rates = () => ({ base: 'NZD', rates: Object.fromEntries(days.map((d, i) => [d, { USD: level(i, 6), EUR: level(i, 7), JPY: level(i, 8) }])) });
const fund = days.map((asOfDate, i) => ({ asOfDate, price: 1.5 * Math.exp(.6 * Math.log(level(i, 0) / 100) + .2 * Math.log(level(i, 6) / 100) + .004 * Math.sin(i * i * .37)) }));

test('fund days match every weekday gap in two years of official prices', () => {
  // Read from the official KiwiSaver High Growth file, 2024-12-30 to 2026-12-22.
  const gaps = ['2025-01-01','2025-01-02','2025-02-06','2025-04-18','2025-04-21','2025-04-25','2025-06-02','2025-06-20','2025-10-27','2025-12-25','2025-12-26','2026-01-01','2026-01-02','2026-02-06','2026-04-03','2026-04-06','2026-04-27','2026-06-01','2026-07-10','2026-10-26'];
  const found = [];
  for (let t = Date.UTC(2024, 11, 30); t <= Date.UTC(2026, 11, 22); t += 864e5) { const d = new Date(t).toISOString().slice(0, 10); if (![0, 6].includes(new Date(t).getUTCDay()) && !isFundDay(d)) found.push(d); }
  assert.deepEqual(found, gaps);
  // Moved holidays: Boxing Day 2026, then 2027 New Year, Waitangi, ANZAC and Christmas.
  for (const d of ['2026-12-28','2027-01-04','2027-02-08','2027-04-26','2027-12-27','2027-12-28']) assert.equal(isFundDay(d), false, d);
  for (const d of ['2026-12-24','2026-12-29','2027-01-05']) assert.equal(isFundDay(d), true, d);
  assert.equal(isFundDay('2036-03-04'), false, 'no estimates past the holiday table');
});
test('matches the tested Python method', () => {
  const out = estimatePrices(fund.slice(0, -2), buildMarket(stocks(), rates()));
  const expected = [['2026-11-02', 1.511793776594145, 1.5007021224352497, 1.522967408908559], ['2026-11-03', 1.4082310814722387, 1.3974300227813135, 1.4191156240349452]];
  assert.equal(out.length, 2);
  out.forEach((e, i) => { assert.equal(e.date, expected[i][0]); [e.price, e.low, e.high].forEach((v, j) => assert.ok(Math.abs(v - expected[i][j + 1]) < 1e-9, `${v} vs ${expected[i][j + 1]}`)); });
});
test('days before the US close match the Python method and are marked', () => {
  const out = estimatePrices(fund.slice(0, -3), buildMarket(stocks('2026-11-03T20:00:00Z'), rates()), '2026-11-04');
  const expected = [['2026-10-30', 0, 1.5038716822738398, 1.4928381505465722, 1.5149867625750986], ['2026-11-02', 0, 1.5131056640032559, 1.5015002227532412, 1.524800806383225], ['2026-11-03', 1, 1.511099026349347, 1.4277248602235995, 1.599341953796569], ['2026-11-04', 2, 1.5110971546041665, 1.4119746693208672, 1.6171781691743006]];
  assert.deepEqual(out.map(e => [e.date, e.lag]), expected.map(e => e.slice(0, 2)));
  out.forEach((e, i) => [e.price, e.low, e.high].forEach((v, j) => assert.ok(Math.abs(v - expected[i][j + 2]) < 1e-9)));
});
test('stops at today, at two missing weekdays, and on holidays and weekends', () => {
  const market = buildMarket(stocks('2026-11-03T20:00:00Z'), rates()), dates = today => estimatePrices(fund.slice(0, -2), market, today).map(e => e.date);
  assert.deepEqual(dates('2026-11-02'), ['2026-11-02']); assert.deepEqual(dates('2026-11-03'), ['2026-11-02', '2026-11-03']);
  assert.deepEqual(dates('2026-11-09'), ['2026-11-02', '2026-11-03', '2026-11-04']);
  assert.deepEqual(estimatePrices(fund, market, '2026-11-04'), [], 'never when official prices are ahead of the market data');
});
test('an unfinished US day is never used', () => {
  assert.equal(buildMarket(stocks('2026-11-03T20:59:00Z'), rates()).until, '2026-11-02');
  assert.equal(buildMarket(stocks('2026-11-03T21:00:00Z'), rates()).until, '2026-11-03');
  const changed = stocks('2026-11-03T18:00:00Z'); changed.SPY.history.at(-1).c *= 2;
  const known = fund.slice(0, -2), run = s => estimatePrices(known, buildMarket(s, rates()));
  assert.deepEqual(run(changed), run(stocks('2026-11-03T18:00:00Z')));
  assert.deepEqual(run(changed).map(e => e.date), ['2026-11-02']);
});
test('waits for the slowest input', () => {
  const late = stocks(); late.AGG.historyDataCutoff = '2026-11-02T22:00:00Z';
  assert.equal(buildMarket(late, rates()).until, '2026-11-02');
  const fx = rates(); delete fx.rates['2026-11-03'];
  assert.equal(buildMarket(stocks(), fx).until, '2026-11-02');
});
test('nothing to estimate when official prices are current, and never more than four days', () => {
  const market = buildMarket(stocks(), rates());
  assert.deepEqual(estimatePrices(fund, market), []);
  assert.equal(estimatePrices(fund.slice(0, -9), market).length, 4);
});
test('rejects missing, malformed or outdated inputs', () => {
  const missing = stocks(); delete missing.VEA; assert.throws(() => buildMarket(missing, rates()));
  const bad = stocks(); bad.EEM.history[5].c = null; assert.throws(() => buildMarket(bad, rates()));
  const old = stocks(); old.SPY.history = old.SPY.history.slice(0, -8); assert.throws(() => buildMarket(old, rates()));
  assert.throws(() => buildMarket(stocks(), { base: 'USD', rates: {} }));
  assert.throws(() => estimatePrices(fund.slice(-100, -2), buildMarket(stocks(), rates())));
});
test('loads six closes and the exchange rates', async () => {
  const calls = [];
  const market = await loadMarket(async url => { calls.push(url); return Response.json(url.includes('/v1/stock') ? stocks()[new URL(url).searchParams.get('symbol')] : rates()); });
  assert.equal(market.until, '2026-11-03'); assert.equal(calls.length, 7); assert.ok(calls[0].startsWith('https://api.frankfurter.dev/v1/'));
});
