// Loan math for the Loan tab: schedules, option comparison, refinance check.
// Pure: no DOM, no network. Rates are in percent (6.4 means 6.4%).

import { monthlyPayment } from './engine.js';

/**
 * Month-by-month schedule. Interest accrues monthly on the balance, as in the engine.
 * extraMonthly: added to every payment. lumpSum: paid once with payment lumpMonth.
 * biweekly: half the payment every two weeks, which is 13 full payments a year; modelled as
 * one twelfth of a payment added each month.
 */
export function amortize({ principal, rate, months, extraMonthly = 0, lumpSum = 0, lumpMonth = 0, biweekly = false }) {
  const payment = monthlyPayment(principal, rate / 100, months);
  const bi = biweekly ? payment / 12 : 0;
  const rows = [];
  let balance = principal, cumInterest = 0, cumPrincipal = 0;
  for (let n = 1; n <= months && balance > 1e-6; n++) {
    const interest = balance * rate / 100 / 12;
    const principalPart = Math.min(payment - interest, balance);
    balance -= principalPart;
    const extra = Math.max(0, Math.min(extraMonthly + bi + (n === lumpMonth ? lumpSum : 0), balance));
    balance -= extra;
    if (balance < 1e-6) balance = 0;
    cumInterest += interest;
    cumPrincipal += principalPart + extra;
    rows.push({ n, year: Math.ceil(n / 12), interest, principal: principalPart, extra,
      paid: interest + principalPart + extra, balance, cumInterest, cumPrincipal });
  }
  return { payment, rows, months: rows.length, totalInterest: cumInterest };
}

/** First payment where more goes to principal (including extra) than to interest, or null. */
export function crossover(rows) {
  const r = rows.find(x => x.principal + x.extra > x.interest);
  return r ? r.n : null;
}

/** Schedule rolled up by loan year. */
export function byYear(rows) {
  const out = [];
  for (const r of rows) {
    let y = out[r.year - 1];
    if (!y) y = out[r.year - 1] = { year: r.year, interest: 0, principal: 0, extra: 0, paid: 0, balance: 0, payments: 0 };
    y.interest += r.interest; y.principal += r.principal; y.extra += r.extra; y.paid += r.paid;
    y.balance = r.balance; y.payments++;
  }
  return out;
}

/** One loan option. downPct, points, rate in percent; lumpYear puts the lump sum with that year's last payment. */
export function loanOption({ price, years, rate, points = 0, downPct, extraMonthly = 0, lumpSum = 0, lumpYear = 1, biweekly = false }) {
  const downPayment = price * downPct / 100;
  const principal = price - downPayment;
  const pointsCost = principal * points / 100;
  const s = amortize({ principal, rate, months: years * 12, extraMonthly, lumpSum, lumpMonth: lumpYear * 12, biweekly });
  return {
    principal, downPayment, pointsCost, cashAtClosing: downPayment + pointsCost,
    payment: s.payment,
    monthlyOutlay: s.months ? s.payment + extraMonthly + (biweekly ? s.payment / 12 : 0) : 0,
    totalInterest: s.totalInterest, months: s.months, schedule: s,
  };
}

/**
 * Compare options against the first one. For each: interest saved versus the first, and
 * the month the points pay for themselves (extra points cost / monthly payment saved). That month is
 * NaN when the term or down payment differs from the first option, since the payments are not comparable.
 */
export function compareLoans(price, options) {
  const res = options.map(o => loanOption({ price, ...o }));
  const base = res[0];
  for (const r of res) {
    r.interestSaved = base.totalInterest - r.totalInterest;
    const extraPoints = r.pointsCost - base.pointsCost;
    const saved = base.payment - r.payment;
    const o = options[res.indexOf(r)], b = options[0];
    const comparable = o.years === b.years && o.downPct === b.downPct;
    r.pointsBreakeven = r === base || extraPoints <= 0 ? null
      : !comparable ? NaN                       // only meaningful against the same term and down payment
      : saved > 0 ? Math.ceil(extraPoints / saved) : Infinity;
  }
  return res;
}

/**
 * Refinance the remaining balance. Closing costs are paid in cash.
 * Returns monthly savings, break-even month, and the lifetime interest change
 * (new interest + closing costs - interest left on the current loan; negative means you save).
 */
export function refinance({ balance, currentRate, remainingMonths, newRate, newYears, closingCosts }) {
  const now = amortize({ principal: balance, rate: currentRate, months: remainingMonths });
  const next = amortize({ principal: balance, rate: newRate, months: newYears * 12 });
  const monthlySavings = now.payment - next.payment;
  return {
    currentPayment: now.payment, newPayment: next.payment, monthlySavings,
    breakevenMonth: monthlySavings > 0 ? Math.ceil(closingCosts / monthlySavings) : null,
    interestLeft: now.totalInterest, newInterest: next.totalInterest,
    lifetimeChange: next.totalInterest + closingCosts - now.totalInterest,
    termChange: newYears * 12 - remainingMonths,
  };
}
