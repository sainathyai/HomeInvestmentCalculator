import { test } from 'node:test';
import assert from 'node:assert/strict';
import { amortize, crossover, byYear, loanOption, compareLoans, refinance } from '../../app/static/js/loan.js';
import { calculate, defaults, validate } from '../../app/static/js/engine.js';
import { LEGACY_DEFAULTS } from '../../app/static/js/state.js';

const near = (a, b, tol = 0.01, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} vs ${b}`);
const sum = (rows, f) => rows.reduce((s, r) => s + f(r), 0);
const BASE = { principal: 280000, rate: 6.4, months: 360 };

test('schedule matches the analysis engine', () => {
  const r = calculate(validate({ ...defaults(), ...LEGACY_DEFAULTS[1], start_year: 2026 }).values);
  const s = amortize(BASE);
  near(s.payment, r.summary.mortgage_payment, 0.01);
  near(s.totalInterest, r.summary.total_interest, 1);
  assert.equal(s.months, 360);
  near(s.rows.at(-1).balance, 0, 1e-6);
});

test('every dollar of principal is repaid and payments add up', () => {
  const s = amortize(BASE);
  near(sum(s.rows, x => x.principal + x.extra), 280000, 0.01);
  near(sum(s.rows, x => x.paid), s.payment * 360, 0.05);
  assert.ok(s.rows.every(x => x.balance >= 0));
});

test('extra monthly payment shortens the loan and saves interest', () => {
  const base = amortize(BASE), extra = amortize({ ...BASE, extraMonthly: 200 });
  assert.ok(extra.months < base.months);
  assert.ok(extra.totalInterest < base.totalInterest);
  near(sum(extra.rows, x => x.principal + x.extra), 280000, 0.01);
  assert.equal(extra.rows.at(-1).balance, 0);
});

test('lump sum comes off the balance with its payment', () => {
  const base = amortize(BASE), lump = amortize({ ...BASE, lumpSum: 10000, lumpMonth: 12 });
  near(base.rows[11].balance - lump.rows[11].balance, 10000, 0.001);
  assert.equal(lump.rows[11].extra, 10000);
});

test('biweekly is one extra payment a year and pays off years early', () => {
  const bi = amortize({ ...BASE, biweekly: true });
  near(sum(bi.rows.slice(0, 12), x => x.paid), bi.payment * 13, 0.01);
  assert.ok(bi.months < 312 && bi.months > 264, `payoff ${bi.months}`);
});

test('extra larger than the balance only pays what is owed', () => {
  const s = amortize({ ...BASE, lumpSum: 1e9, lumpMonth: 1 });
  assert.equal(s.months, 1);
  near(s.rows[0].principal + s.rows[0].extra, 280000, 1e-6);
});

test('no loan and zero rate', () => {
  assert.equal(amortize({ principal: 0, rate: 6, months: 360 }).months, 0);
  const z = amortize({ principal: 120000, rate: 0, months: 120 });
  near(z.payment, 1000, 1e-9);
  assert.equal(z.totalInterest, 0);
  assert.equal(crossover(z.rows), 1);
});

test('crossover is the first payment with more principal than interest', () => {
  const s = amortize(BASE);
  const c = crossover(s.rows);
  const at = s.rows[c - 1], before = s.rows[c - 2];
  assert.ok(at.principal > at.interest);
  assert.ok(before.principal <= before.interest);
  // Closed form: interest < payment / 2  <=>  balance < payment / (2 * monthly rate)
  assert.ok(before.balance < s.payment / (2 * 0.064 / 12));
});

test('yearly roll-up adds up', () => {
  const s = amortize(BASE), y = byYear(s.rows);
  assert.equal(y.length, 30);
  near(sum(y, x => x.interest), s.totalInterest, 0.01);
  assert.equal(y[0].payments, 12);
  near(y[4].balance, s.rows[59].balance, 1e-9);
});

test('loan option: down payment, points and outlay', () => {
  const o = loanOption({ price: 400000, years: 30, rate: 6, points: 1, downPct: 10, extraMonthly: 100 });
  assert.equal(o.principal, 360000);
  assert.equal(o.pointsCost, 3600);
  assert.equal(o.cashAtClosing, 43600);
  near(o.monthlyOutlay, o.payment + 100, 1e-9);
  assert.equal(loanOption({ price: 400000, years: 30, rate: 6, downPct: 100 }).months, 0);
});

test('compare: interest saved and points break-even against option A', () => {
  const [a, b, c, d] = compareLoans(350000, [
    { years: 30, rate: 6.4, downPct: 20 },
    { years: 30, rate: 6.15, points: 1, downPct: 20 },
    { years: 15, rate: 6.4, downPct: 20 },
    { years: 30, rate: 6.5, points: 1, downPct: 20 },
  ]);
  assert.equal(a.interestSaved, 0);
  assert.equal(a.pointsBreakeven, null);
  near(b.interestSaved, a.totalInterest - b.totalInterest, 1e-9);
  assert.equal(b.pointsBreakeven, Math.ceil(2800 / (a.payment - b.payment)));
  assert.ok(c.interestSaved > 0);
  assert.equal(c.pointsBreakeven, null);
  assert.equal(d.pointsBreakeven, Infinity);
  const [, e] = compareLoans(350000, [{ years: 30, rate: 6.4, downPct: 20 }, { years: 15, rate: 5.9, points: 1, downPct: 20 }]);
  assert.ok(Number.isNaN(e.pointsBreakeven));
});

test('refinance: savings, break-even and lifetime change', () => {
  const r = refinance({ balance: 250000, currentRate: 7, remainingMonths: 300, newRate: 5.5, newYears: 25, closingCosts: 6000 });
  assert.ok(r.monthlySavings > 0);
  assert.equal(r.breakevenMonth, Math.ceil(6000 / r.monthlySavings));
  near(r.lifetimeChange, r.newInterest + 6000 - r.interestLeft, 1e-9);
  assert.ok(r.lifetimeChange < 0);
  assert.equal(r.termChange, 0);
  const worse = refinance({ balance: 250000, currentRate: 5, remainingMonths: 300, newRate: 6, newYears: 25, closingCosts: 6000 });
  assert.equal(worse.breakevenMonth, null);
  assert.ok(worse.lifetimeChange > 0);
});
