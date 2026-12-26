// Run with: npm test   (or: node --test tests/js/)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { incomeTax, marginalRate, saltCap, pmiDeductibleShare, ownerTaxSaving } from '../../app/static/js/tax.js';
import { analyze, calculate, defaults, validate, monthlyPayment } from '../../app/static/js/engine.js';

const near = (a, b, tol = 1, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} vs ${b}`);
import { LEGACY_DEFAULTS } from '../../app/static/js/state.js';
// Hand-checked figures below were worked out on the first defaults; pin them so they stay valid.
const OLD = LEGACY_DEFAULTS[1];
const run = (over = {}) => calculate(validate({ ...defaults(), ...OLD, start_year: 2026, ...over }).values);

const SCENARIOS = {
  base: {},
  low_income: { income: 50000 },
  high_income_big_home: { income: 600000, home_price: 2000000, filing_status: 'married_jointly', monthly_rent: 8000 },
  short_loan: { loan_years: '15', years: 30 },
  small_down: { down_payment_pct: 5, pmi_rate: 1 },
};

// ── Tax rules ──────────────────────────────────────────────────────

test('income tax uses 2026 brackets', () => {
  near(incomeTax(50000, 'single'), 1240 + 37600 * 0.12, 0.01);
  near(incomeTax(0, 'single'), 0, 0);
  near(incomeTax(24800, 'married_jointly'), 2480, 0.01);
});

test('bracket comes from taxable income, not gross (C1)', () => {
  // $50k gross single: taxable $33,900, so 12%, not 22%
  assert.equal(marginalRate(50000 - 16100, 'single'), 0.12);
  assert.equal(run({ income: 50000 }).summary.marginal_rate, 0.12);
});

test('SALT cap: 2026 amount, phase-down, floor, 2030 reset, married separately (C3)', () => {
  assert.equal(saltCap(2026, 100000, 'single'), 40400);
  near(saltCap(2026, 600000, 'single'), 40400 - 0.3 * 95000, 0.01);
  assert.equal(saltCap(2026, 700000, 'single'), 10000);
  assert.equal(saltCap(2030, 100000, 'single'), 10000);
  assert.equal(saltCap(2026, 100000, 'married_separately'), 20200);
  assert.equal(saltCap(2029, 100000, 'single'), Math.round(40000 * 1.01 ** 4));
});

test('PMI deduction phases out 10% per $1,000 above $100k', () => {
  assert.equal(pmiDeductibleShare(2026, 100000, 'single'), 1);
  near(pmiDeductibleShare(2026, 100500, 'single'), 0.9, 1e-9);
  near(pmiDeductibleShare(2026, 105000, 'single'), 0.5, 1e-9);
  assert.equal(pmiDeductibleShare(2026, 109001, 'single'), 0);
  near(pmiDeductibleShare(2026, 50250, 'married_separately'), 0.9, 1e-9);
});

test('saving = renter tax minus owner tax, same bracket', () => {
  const t = ownerTaxSaving({ year: 2026, income: 100000, status: 'single', propertyTax: 6000, interest: 20000, avgBalance: 300000 });
  near(t.saving, 9900 * 0.22, 0.01);   // itemized 26,000 vs standard 16,100
});

test('saving is exact across a bracket edge (C1)', () => {
  const t = ownerTaxSaving({ year: 2026, income: 70000, status: 'single', propertyTax: 0, interest: 30000, avgBalance: 400000 });
  near(t.saving, (1240 + 38000 * 0.12 + 3500 * 0.22) - (1240 + 27600 * 0.12), 0.01);
});

test('interest deduction limited to $750k of loan (C4)', () => {
  const t = ownerTaxSaving({ year: 2026, income: 900000, status: 'married_jointly', propertyTax: 0, interest: 90000, avgBalance: 1500000 });
  near(t.deductibleInterest, 45000, 0.01);
});

test('state income tax shares the SALT cap with property tax', () => {
  // Renter already deducts $20k state tax; owner's $30k property tax only fills the cap to $40,400.
  const t = ownerTaxSaving({ year: 2026, income: 300000, status: 'single', stateIncomeTax: 20000, propertyTax: 30000, interest: 0, avgBalance: 0 });
  near(t.ownerItemized, 40400, 0.01);
  near(t.renterItemized, 20000, 0.01);
});

test('no saving without enough deductions', () => {
  const t = ownerTaxSaving({ year: 2026, income: 100000, status: 'married_jointly', propertyTax: 3000, interest: 5000, avgBalance: 100000 });
  assert.equal(t.saving, 0);
});

// ── Engine ─────────────────────────────────────────────────────────

for (const [name, over] of Object.entries(SCENARIOS)) {
  test(`[${name}] tax saving is never negative`, () => {
    const r = run(over);
    r.annual_buyer.forEach(row => assert.ok(row.tax_benefit >= 0 && !Object.is(row.tax_benefit, -0)));
    r.charts.tax_savings.forEach(v => assert.ok(v >= 0));
  });

  test(`[${name}] yearly rows add up to their totals`, () => {
    const r = run(over);
    for (const b of r.annual_buyer) {
      const parts = b.pi + b.property_tax + b.insurance + b.hoa + b.maintenance + b.pmi + b.utilities - b.tax_benefit;
      near(b.total, parts, 5, `year ${b.year}`);
    }
    for (const rr of r.annual_renter) near(rr.total, rr.rent + rr.insurance, 2);
  });

  test(`[${name}] each year's tax saving lands in that year (C5)`, () => {
    const r = run(over);
    r.annual_buyer.forEach((b, i) => near(b.tax_benefit, r.annual_tax[i].saving, 1));
  });
}

test('no P&I after the loan is paid off', () => {
  const r = run(SCENARIOS.short_loan);
  r.annual_buyer.slice(15).forEach(b => assert.equal(b.pi, 0));
  assert.ok(r.annual_buyer[14].pi > 0);
});

test('payment formula, including a 0% loan', () => {
  near(monthlyPayment(280000, 0.064, 360), 1751.42, 0.01);
  near(monthlyPayment(120000, 0, 120), 1000, 1e-9);
  near(run({ mortgage_rate: 0 }).summary.total_interest, 0, 0);
});

test('property tax follows home value, not compounded on top (C6)', () => {
  const r = run({ home_appreciation: 3, property_tax_rate: 2 });
  near(r.annual_buyer[0].property_tax, 7000, 1);
  near(r.annual_buyer[29].property_tax, 7000 * 1.03 ** 29, 2);
});

test('assessment cap limits taxable value growth', () => {
  const r = run({ home_appreciation: 8, property_tax_rate: 2, assessment_cap_pct: 2 });
  near(r.annual_buyer[10].property_tax, 7000 * 1.02 ** 10, 2);
});

test('insurance and HOA grow by their own rates, not rent (C7)', () => {
  const r = run({ rent_inflation: 10, insurance_inflation: 0, hoa_inflation: 10, hoa_monthly: 100 });
  near(r.annual_buyer[4].insurance, 3000, 1);
  near(r.annual_buyer[1].hoa, 1320, 1);
  near(r.annual_renter[4].insurance, 250, 1);
});

test('PMI stops at 78% of the original price (C8)', () => {
  const price = 400000, loan = price * 0.9, rate = 0.064 / 12;
  const pay = monthlyPayment(loan, 0.064, 360);
  let bal = loan, months = 0;
  while (bal > 0.78 * price) { months++; bal -= pay - bal * rate; }
  const r = run({ home_price: price, down_payment_pct: 10, pmi_rate: 1, home_appreciation: 10 });
  near(r.summary.total_pmi, months * loan * 0.01 / 12, 1);
});

test('PMI on request at 80% ends sooner', () => {
  const o = { down_payment_pct: 10, pmi_rate: 1 };
  assert.ok(run({ ...o, pmi_removal: '80' }).summary.total_pmi < run(o).summary.total_pmi);
});

test('no PMI when the loan starts at or under 80%', () => {
  assert.equal(run({ down_payment_pct: 20, pmi_rate: 1 }).summary.total_pmi, 0);
  assert.equal(run({ down_payment_pct: 21, pmi_rate: 1 }).summary.total_pmi, 0);
});

test('both sides invest their savings (C9)', () => {
  const r = run(SCENARIOS.short_loan);
  assert.ok(r.charts.buyer_portfolio.at(-1) > 0, 'buyer invests after payoff');
  r.charts.net_worth_rent.forEach(v => assert.ok(v > 0));
});

test('first-year insurance equals the input', () => {
  assert.equal(run({ home_insurance_yr: 2400 }).annual_buyer[0].insurance, 2400);
});

test('break-even: buying stays ahead from that month on', () => {
  const r = run();
  if (r.summary.advantage === 'buying') {
    assert.ok(r.summary.breakeven_month >= 1);
    const y = Math.ceil(r.summary.breakeven_month / 12);
    r.charts.net_worth_buy.slice(y).forEach((v, i) => assert.ok(v > r.charts.net_worth_rent[y + i]));
  } else {
    assert.equal(r.summary.breakeven_year, null);
  }
  assert.equal(run({ home_appreciation: -2 }).summary.breakeven_year, null);
});

// ── Validation (C10) ───────────────────────────────────────────────

test('bad inputs return field errors instead of crashing', () => {
  const a = analyze({ years: 0, home_price: 'abc', loan_years: '25', income: '' });
  assert.equal(a.ok, false);
  assert.deepEqual(Object.keys(a.errors).sort(), ['home_price', 'income', 'loan_years', 'years']);
  assert.match(a.errors.years, /between 1 and 50/);
});

test('missing fields take defaults; $ and commas are accepted', () => {
  const a = analyze({ home_price: '$450,000' });
  assert.equal(a.ok, true);
  assert.equal(a.result.summary.loan_amount, 360000);
});

test('monthly series line up with the yearly ones', () => {
  const r = run({ years: 10, down_payment_pct: 10 });
  const m = r.charts.monthly;
  assert.equal(m.net_worth_buy.length, 120);
  for (let y = 1; y <= 10; y++) {
    near(m.net_worth_buy[y * 12 - 1], r.charts.net_worth_buy[y - 1], 1, `buy y${y}`);
    near(m.net_worth_rent[y * 12 - 1], r.charts.net_worth_rent[y - 1], 1, `rent y${y}`);
  }
  near(m.cost_buy.slice(0, 12).reduce((a, b) => a + b, 0), r.annual_buyer[0].total, 1);
  const b = r.annual_buyer[0];
  near(b.interest + b.principal, b.pi, 1);
});

test('renter starts by investing the down payment and closing costs', () => {
  // Rent far above owning costs: the renter never adds savings, and with 0% return the portfolio
  // stays exactly at what the buyer paid up front.
  const r = run({ monthly_rent: 50000, invest_return: 0, years: 3 });
  const upfront = r.summary.down_payment_amt + r.summary.closing_costs_amt;
  assert.equal(upfront, 350000 * 0.2 + 350000 * 0.03);
  r.charts.net_worth_rent.forEach(v => near(v, upfront, 0.01));
  r.charts.renter_added.forEach(v => assert.equal(v, 0));
  // With growth, the start compounds: one year at 7% on the up-front amount
  const g = run({ monthly_rent: 50000, invest_return: 7, years: 1 });
  near(g.charts.net_worth_rent[0], upfront * 1.07, 1);
  // Normal case: net worth = start + savings added + growth (growth >= 0 at a positive return)
  const n = run({});
  n.charts.net_worth_rent.forEach((v, i) => assert.ok(v >= upfront + n.charts.renter_added[i] - 1));
});
