import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rng, normal, quantile, simulate } from '../../app/static/js/outcomes.js';
import { load, store, addScenario, removeScenario, inputDiff, KEY, MAX } from '../../app/static/js/scenarios.js';
import { calculate, validate, defaults } from '../../app/static/js/engine.js';

const memory = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }; };
const base = { ...defaults(), start_year: 2026 };

// ── Engine paths ──
test('fixed paths equal to the averages give the same result as no paths', () => {
  const p = validate(base).values;
  const n = p.years;
  const a = calculate(p), b = calculate(p, { home: Array(n).fill(0.035), invest: Array(n).fill(0.07) });
  assert.equal(a.summary.difference, b.summary.difference);
  assert.equal(a.summary.breakeven_month, b.summary.breakeven_month);
});

test('higher appreciation path helps the buyer', () => {
  const p = validate(base).values, n = p.years;
  const lo = calculate(p, { home: Array(n).fill(0.01), invest: Array(n).fill(0.07) });
  const hi = calculate(p, { home: Array(n).fill(0.06), invest: Array(n).fill(0.07) });
  assert.ok(hi.summary.difference > lo.summary.difference);
});

// ── Outcomes ──
test('seeded generator repeats and stays in range', () => {
  const a = rng(7), b = rng(7);
  const xs = Array.from({ length: 1000 }, a);
  assert.deepEqual(xs.slice(0, 5), Array.from({ length: 5 }, b));
  assert.ok(xs.every(x => x >= 0 && x < 1));
  const r = rng(3), zs = Array.from({ length: 20000 }, () => normal(r));
  const mean = zs.reduce((s, z) => s + z, 0) / zs.length;
  const sd = Math.sqrt(zs.reduce((s, z) => s + (z - mean) ** 2, 0) / zs.length);
  assert.ok(Math.abs(mean) < 0.03 && Math.abs(sd - 1) < 0.03, `${mean} ${sd}`);
});

test('quantile interpolates', () => {
  assert.equal(quantile([0, 10], 0.5), 5);
  assert.equal(quantile([1, 2, 3, 4, 5], 0.1), 1.4);
  assert.equal(quantile([], 0.5), null);
});

test('no volatility collapses the band onto the plain result', () => {
  const s = simulate(base, { runs: 5, homeSd: 0, investSd: 0 });
  const r = calculate(validate(base).values);
  const last = s.years - 1;
  assert.ok(Math.abs(s.p50[last] - r.summary.difference) < 2);
  assert.equal(s.p10[last], s.p90[last]);
  assert.equal(s.chanceBuyAhead, r.summary.difference > 0 ? 1 : 0);
});

test('band is ordered, repeatable for a seed, and widens with volatility', () => {
  const a = simulate({ ...base, years: 15 }, { runs: 120, seed: 4 });
  const b = simulate({ ...base, years: 15 }, { runs: 120, seed: 4 });
  assert.deepEqual(a, b);
  a.p10.forEach((v, i) => assert.ok(v <= a.p50[i] && a.p50[i] <= a.p90[i]));
  const narrow = simulate({ ...base, years: 15 }, { runs: 120, seed: 4, homeSd: 1, investSd: 3 });
  const w = x => x.p90.at(-1) - x.p10.at(-1);
  assert.ok(w(a) > w(narrow));
  assert.ok(a.chanceBuyAhead >= 0 && a.chanceBuyAhead <= 1);
});

// ── Scenarios ──
test('save, rename-by-name replace, remove and reload', () => {
  const st = memory();
  let { list, error } = addScenario([], '  Starter   home ', { home_price: 300000 }, 1000);
  assert.equal(error, null);
  assert.equal(list[0].name, 'Starter home');
  assert.equal(list[0].values.home_price, 300000);
  assert.equal(list[0].values.monthly_rent, defaults().monthly_rent);
  ({ list } = addScenario(list, 'Bigger', { home_price: 500000 }, 2000));
  const id = list[1].id;
  ({ list } = addScenario(list, 'starter HOME', { home_price: 320000 }, 3000));
  assert.equal(list.length, 2);
  assert.equal(list[0].values.home_price, 320000);
  assert.equal(list[0].id, id);
  store(st, list);
  assert.deepEqual(load(st), list);
  assert.equal(removeScenario(list, id).length, 1);
});

test('names are required and limited, and the list is capped', () => {
  assert.ok(addScenario([], '  ', {}).error);
  assert.ok(addScenario([], 'x'.repeat(61), {}).error);
  let list = [];
  for (let i = 0; i < MAX; i++) ({ list } = addScenario(list, `S${i}`, {}, i));
  assert.ok(addScenario(list, 'One more', {}).error);
  assert.equal(addScenario(list, 'S3', { years: 10 }).error, null);
});

test('bad stored data loads as empty', () => {
  const st = memory();
  st.setItem(KEY, '{not json');
  assert.deepEqual(load(st), []);
  st.setItem(KEY, JSON.stringify([{ name: 'ok', values: {} }, { nope: 1 }, null]));
  assert.equal(load(st).length, 1);
});

test('input diff lists only changed fields with labels', () => {
  const d = inputDiff({ home_price: '500000', mortgage_rate: '7.21' }, { home_price: 400000, years: 20 });
  assert.deepEqual(d.map(x => x.key), ['home_price', 'years']);
  assert.equal(d[0].label, 'Home price');
});
