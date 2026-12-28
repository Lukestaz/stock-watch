import test from 'node:test';
import assert from 'node:assert/strict';
import { validateFundView, chartPoints, axisTicks } from '../../site/simplicity-view.mjs';
const id = 'simplicity:kiwisaver:high-growth';
const value = () => ({ snapshot: { seriesId: id, currency: 'NZD', asOfDate: '2026-11-04', price: 1.2, fetchedAt: '2026-11-07T10:00:00Z' }, history: [{ asOfDate: '2026-11-04', price: 1.2 }] });
test('accepts matching public history and snapshot', () => assert.equal(validateFundView(value(), id).history.length, 1));
test('rejects cross-scheme snapshots', () => assert.throws(() => validateFundView(value(), 'simplicity:investment:high-growth')));
test('rejects mismatched or malformed prices', () => {
  const a = value(); a.history[0].price = 1.3;
  assert.throws(() => validateFundView(a, id));
  const b = value(); b.history[0].asOfDate = '2026-02-31';
  assert.throws(() => validateFundView(b, id));
});
test('handles single-point and flat charts without NaN', () => {
  assert.equal(chartPoints([]), '');
  assert.ok(!/NaN|Infinity/.test(chartPoints(value().history)));
  assert.ok(!/NaN|Infinity/.test(chartPoints([{ asOfDate: '2026-11-03', price: 1.2 }, ...value().history])));
});
test('axis ticks are round, inside the range and never repeat a label', () => {
  for (const [low, high] of [[1.5575,1.6863],[1.0001,1.0009],[0.98,2.41],[1.2,1.3]]) {
    const { ticks, decimals } = axisTicks(low, high), labels = ticks.map(n => n.toFixed(decimals));
    assert.ok(ticks.length >= 3 && ticks.length <= 7, `${low}-${high}: ${labels}`);
    assert.ok(ticks.every(n => n >= low - 1e-9 && n <= high + 1e-9));
    assert.equal(new Set(labels).size, labels.length);
    ticks.forEach((n, i) => assert.ok(Math.abs(n - Number(labels[i])) < 1e-9));
  }
});
