// Buy-vs-rent engine. Runs in the browser and under Node for tests.
// Pure: no DOM, no network.

import { FILING, TAX_YEAR, ownerTaxSaving } from './tax.js';

const num = (def, min, max, label) => ({ type: 'num', def, min, max, label });
const int = (def, min, max, label) => ({ type: 'int', def, min, max, label });
const choice = (def, choices, label) => ({ type: 'choice', def, choices, label });

/**
 * Every input: default, allowed range and label (used for errors). Percent inputs are in percent.
 * Market defaults (set 2026-12-25; see docs/DEFAULTS.md): $500k home, 7.21% rate (Freddie Mac,
 * Dec 24 2026), 2% property tax (new construction and MUD areas), $2,600 rent for a $500k home.
 * Changing a default changes what links mean: bump LINK_VERSION and record the old values in
 * state.js LEGACY_DEFAULTS.
 */
export const INPUTS = {
  home_price:           num(500000, 10000, 20000000, 'Home price'),
  down_payment_pct:     num(20, 0, 100, 'Down payment'),
  mortgage_rate:        num(7.21, 0, 20, 'Mortgage rate'),
  loan_years:           choice('30', ['10', '15', '20', '30'], 'Loan term'),
  pmi_rate:             num(0.5, 0, 3, 'PMI rate'),
  pmi_removal:          choice('78', ['78', '80'], 'PMI removal'),
  property_tax_rate:    num(2.0, 0, 10, 'Property tax rate'),
  assessment_cap_pct:   num(0, 0, 50, 'Assessment cap'),
  home_insurance_yr:    num(3000, 0, 100000, 'Home insurance'),
  insurance_inflation:  num(3.0, 0, 20, 'Insurance growth'),
  hoa_monthly:          num(100, 0, 10000, 'HOA fee'),
  hoa_inflation:        num(3.0, 0, 20, 'HOA and utilities growth'),
  maintenance_pct:      num(1.0, 0, 5, 'Maintenance'),
  utilities_premium:    num(0, 0, 5000, 'Extra utilities'),
  monthly_rent:         num(2600, 1, 100000, 'Monthly rent'),
  rent_inflation:       num(3.0, 0, 20, 'Rent growth'),
  renters_insurance_yr: num(250, 0, 10000, 'Renters insurance'),
  home_appreciation:    num(3.5, -10, 20, 'Home appreciation'),
  invest_return:        num(7.0, -10, 20, 'Investment return'),
  closing_costs_pct:    num(3.0, 0, 10, 'Closing costs'),
  selling_costs_pct:    num(7.0, 0, 15, 'Selling costs'),
  filing_status:        choice('single', Object.keys(FILING), 'Filing status'),
  income:               num(100000, 0, 10000000, 'Income'),
  state_income_tax:     num(0, 0, 1000000, 'State and local income tax'),
  other_itemized:       num(0, 0, 1000000, 'Other itemized deductions'),
  years:                int(30, 1, 50, 'Years'),
  start_year:           int(Math.max(TAX_YEAR, new Date().getFullYear()), TAX_YEAR, 2100, 'Start year'),
};

export function defaults() {
  return Object.fromEntries(Object.entries(INPUTS).map(([k, s]) => [k, s.def]));
}

const fmtLimit = n => Math.abs(n) >= 1000 ? n.toLocaleString('en-US') : String(n);

/**
 * Check raw form values. Missing fields take their default.
 * Returns { values, errors } where errors maps field name to a message.
 */
export function validate(raw = {}) {
  const values = {}, errors = {};
  for (const [key, spec] of Object.entries(INPUTS)) {
    let v = raw[key];
    if (v === undefined || v === null) v = spec.def;
    if (spec.type === 'choice') {
      v = String(v);
      if (!spec.choices.includes(v)) errors[key] = `${spec.label}: choose one of the options`;
      values[key] = v;
      continue;
    }
    if (typeof v === 'string') v = v.trim().replace(/[$,%\s]/g, '');
    if (v === '') { errors[key] = `${spec.label} is required`; continue; }
    const n = Number(v);
    if (!Number.isFinite(n)) { errors[key] = `${spec.label} must be a number`; continue; }
    if (spec.type === 'int' && !Number.isInteger(n)) { errors[key] = `${spec.label} must be a whole number`; continue; }
    if (n < spec.min || n > spec.max) {
      errors[key] = `${spec.label} must be between ${fmtLimit(spec.min)} and ${fmtLimit(spec.max)}`;
      continue;
    }
    values[key] = n;
  }
  return { values, errors };
}

/** Monthly principal and interest payment. */
export function monthlyPayment(principal, annualRate, months) {
  if (principal <= 0) return 0;
  const r = annualRate / 12;
  if (r === 0) return principal / months;
  return principal * r / (1 - (1 + r) ** -months);
}

const monthlyGrowth = annual => (1 + annual) ** (1 / 12) - 1;
const r0 = v => Math.round(v) + 0;   // round, and turn -0 into 0
const r2 = v => Math.round(v * 100) / 100 + 0;

/** Validate and calculate. Returns { ok: true, result } or { ok: false, errors }. */
export function analyze(raw) {
  const { values, errors } = validate(raw);
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, result: calculate(values) };
}

/**
 * Run the simulation on validated values (see validate).
 * paths (optional): { home: [...], invest: [...] } yearly growth rates as decimals, one per
 * year, used instead of the fixed appreciation and return (for the range of outcomes).
 */
export function calculate(p, paths = null) {
  const pct = k => p[k] / 100;
  const price = p.home_price;
  const status = p.filing_status;
  const years = p.years;
  const termMonths = Number(p.loan_years) * 12;

  const downPayment = price * pct('down_payment_pct');
  const closingCosts = price * pct('closing_costs_pct');
  const loan = price - downPayment;
  const rate = pct('mortgage_rate');
  const payment = monthlyPayment(loan, rate, termMonths);

  // PMI: only when the loan starts above 80% of the price. It stops once the
  // balance reaches 78% (automatic) or 80% (on request) of the original price,
  // and in any case at the midpoint of the loan term.
  const pmiRequired = loan > 0.8 * price && p.pmi_rate > 0;
  const pmiStopBalance = Number(p.pmi_removal) / 100 * price;
  const pmiMonthly = loan * pct('pmi_rate') / 12;

  const gHome = monthlyGrowth(pct('home_appreciation'));
  const gInvest = monthlyGrowth(pct('invest_return'));
  const sellPct = pct('selling_costs_pct');
  const capPct = pct('assessment_cap_pct');

  // State that carries across years
  let homeValue = price;
  let assessed = price;
  let balance = loan;
  let renterPortfolio = downPayment + closingCosts;  // renter invests what the buyer paid up front
  let renterAdded = 0;                                // monthly savings the renter invested since
  let buyerPortfolio = 0;
  let insuranceYr = p.home_insurance_yr;
  let rentersInsYr = p.renters_insurance_yr;
  let hoa = p.hoa_monthly;
  let utilities = p.utilities_premium;
  let rent = p.monthly_rent;
  let cumInterest = 0, cumPrincipal = 0, cumPmi = 0, cumTaxSaving = 0;
  let month = 0;

  const monthly = [];   // one entry per month
  const annualBuyer = [], annualRenter = [], annualTax = [];

  for (let y = 1; y <= years; y++) {
    const calendarYear = p.start_year + y - 1;
    if (y > 1) {
      insuranceYr *= 1 + pct('insurance_inflation');
      rentersInsYr *= 1 + pct('insurance_inflation');
      hoa *= 1 + pct('hoa_inflation');
      utilities *= 1 + pct('hoa_inflation');
      rent *= 1 + pct('rent_inflation');
      assessed = capPct > 0 ? Math.min(homeValue, assessed * (1 + capPct)) : homeValue;
    }
    const propertyTaxYr = assessed * pct('property_tax_rate');
    const gHomeY = paths ? monthlyGrowth(paths.home[y - 1]) : gHome;
    const gInvestY = paths ? monthlyGrowth(paths.invest[y - 1]) : gInvest;

    // Pass 1: the loan and the owner's costs for each month of the year.
    const months = [];
    let yrInterest = 0, yrPmi = 0, balanceSum = 0;
    for (let i = 0; i < 12; i++) {
      month++;
      const startBalance = balance;
      const interest = balance > 0 ? balance * rate / 12 : 0;
      const principal = balance > 0 ? Math.min(payment - interest, balance) : 0;
      const pmi = pmiRequired && startBalance > pmiStopBalance && month <= termMonths / 2 ? pmiMonthly : 0;
      const maintenance = homeValue * pct('maintenance_pct') / 12;
      balanceSum += startBalance;
      balance = Math.max(0, balance - principal);
      homeValue *= 1 + gHomeY;
      yrInterest += interest;
      yrPmi += pmi;
      months.push({ month, interest, principal, pmi, maintenance, hv: homeValue, bal: balance });
    }

    // The year's tax saving, credited in the same year.
    const tax = ownerTaxSaving({
      year: calendarYear, income: p.income, status,
      stateIncomeTax: p.state_income_tax, otherItemized: p.other_itemized,
      propertyTax: propertyTaxYr, interest: yrInterest, avgBalance: balanceSum / 12, pmi: yrPmi,
    });
    const benefit = tax.saving / 12;

    // Pass 2: cash flows and portfolios. Whoever pays less in a month invests the difference.
    const yb = { interest: 0, principal: 0, pi: 0, property_tax: 0, insurance: 0, hoa: 0, maintenance: 0, pmi: 0, utilities: 0, tax_benefit: 0, total: 0 };
    const yr = { rent: 0, insurance: 0, total: 0 };
    for (const m of months) {
      const pi = m.interest + m.principal;
      const buyCost = pi + propertyTaxYr / 12 + insuranceYr / 12 + hoa + m.maintenance + m.pmi + utilities - benefit;
      const rentCost = rent + rentersInsYr / 12;
      renterPortfolio *= 1 + gInvestY;
      buyerPortfolio *= 1 + gInvestY;
      if (buyCost > rentCost) { renterPortfolio += buyCost - rentCost; renterAdded += buyCost - rentCost; }
      else buyerPortfolio += rentCost - buyCost;

      cumInterest += m.interest; cumPrincipal += m.principal; cumPmi += m.pmi; cumTaxSaving += benefit;
      Object.entries({ interest: m.interest, principal: m.principal, pi, property_tax: propertyTaxYr / 12, insurance: insuranceYr / 12, hoa,
        maintenance: m.maintenance, pmi: m.pmi, utilities, tax_benefit: benefit, total: buyCost })
        .forEach(([k, v]) => { yb[k] += v; });
      yr.rent += rent; yr.insurance += rentersInsYr / 12; yr.total += rentCost;

      const nwBuy = m.hv - m.bal - m.hv * sellPct + buyerPortfolio;
      monthly.push({ ...m, buyCost, rentCost, benefit, buyerPortfolio, renterPortfolio, renterAdded, nwBuy });
    }

    // Year-end values (home value and balance are now at the end of the year)
    const last = monthly[monthly.length - 1];
    last.homeValue = homeValue;
    last.balance = balance;
    const equity = homeValue - balance;
    const buyNW = equity - homeValue * sellPct + buyerPortfolio;
    Object.assign(last, { equity, buyNW, rentNW: renterPortfolio });

    annualBuyer.push({ year: y, ...Object.fromEntries(Object.entries(yb).map(([k, v]) => [k, r0(v)])) });
    annualRenter.push({ year: y, ...Object.fromEntries(Object.entries(yr).map(([k, v]) => [k, r0(v)])) });
    annualTax.push({
      year: y, calendar_year: calendarYear, saving: r0(tax.saving), itemizes: tax.itemizes,
      owner_itemized: r0(tax.ownerItemized), standard: tax.standard, salt_cap: r0(tax.saltCap),
      deductible_interest: r0(tax.deductibleInterest), deductible_pmi: r0(tax.deductiblePmi),
      marginal_rate: tax.marginalRate,
    });
    Object.assign(last, { cumInterest, cumPrincipal, propertyTaxYr, pmiYr: yrPmi, taxSaving: tax.saving });
  }

  const breakevenMonth = findBreakeven(monthly);
  const yearEnds = monthly.filter((_, i) => (i + 1) % 12 === 0);
  const first = annualTax[0];
  const finalBuy = yearEnds.at(-1).buyNW, finalRent = yearEnds.at(-1).rentNW;

  const summary = {
    mortgage_payment: r2(payment),
    final_buy_networth: r0(finalBuy),
    final_rent_networth: r0(finalRent),
    difference: r0(finalBuy - finalRent),
    advantage: finalBuy > finalRent ? 'buying' : 'renting',
    breakeven_month: breakevenMonth,
    breakeven_year: breakevenMonth == null ? null : Math.round(breakevenMonth / 12 * 10) / 10,
    total_interest: r0(cumInterest),
    total_principal: r0(cumPrincipal),
    final_home_value: r0(yearEnds.at(-1).homeValue),
    total_pmi: r0(cumPmi),
    total_tax_savings: r0(cumTaxSaving),
    avg_annual_tax_benefit: r0(cumTaxSaving / years),
    marginal_rate: first.marginal_rate,
    standard_deduction: first.standard,
    itemizes_year1: first.itemizes,
    salt_cap_year1: first.salt_cap,
    down_payment_amt: r0(downPayment),
    closing_costs_amt: r0(closingCosts),
    loan_amount: r0(loan),
    invest_return_pct: p.invest_return,
    selling_costs_pct: p.selling_costs_pct,
    years,
    start_year: p.start_year,
  };

  const col = f => yearEnds.map(f);
  const charts = {
    year_labels: annualBuyer.map(r => r.year),
    net_worth_buy: col(m => r2(m.buyNW)),
    net_worth_rent: col(m => r2(m.rentNW)),
    buyer_portfolio: col(m => r2(m.buyerPortfolio)),
    renter_added: col(m => r2(m.renterAdded)),   // monthly savings invested to date (excludes the start)
    home_value: col(m => r2(m.homeValue)),
    mortgage_balance: col(m => r2(m.balance)),
    equity: col(m => r2(m.equity)),
    cumulative_interest: col(m => r2(m.cumInterest)),
    cumulative_principal: col(m => r2(m.cumPrincipal)),
    // Average monthly cost over each year
    monthly_cost_buy: annualBuyer.map(r => r2(r.total / 12)),
    monthly_cost_rent: annualRenter.map(r => r2(r.total / 12)),
    tax_savings: annualTax.map(r => r.saving),
    pmi_payments: col(m => r2(m.pmiYr)),
    // One entry per month, for the monthly view
    monthly: {
      net_worth_buy: monthly.map(m => r0(m.nwBuy)),
      net_worth_rent: monthly.map(m => r0(m.renterPortfolio)),
      cost_buy: monthly.map(m => r2(m.buyCost)),
      cost_rent: monthly.map(m => r2(m.rentCost)),
    },
  };

  return { summary, charts, annual_buyer: annualBuyer, annual_renter: annualRenter, annual_tax: annualTax };
}

// First month after which buying stays ahead to the end. Null if renting ends ahead.
function findBreakeven(monthly) {
  let lastBehind = 0;
  monthly.forEach((m, i) => { if (m.nwBuy <= m.renterPortfolio) lastBehind = i + 1; });
  return lastBehind === monthly.length ? null : lastBehind + 1;
}
