// Federal tax rules used by the engine. Tax year 2026 (IRS Rev. Proc. 2025-32 and
// the 2025 budget act). Brackets are held at 2026 values for later years, and so is
// income, so both stay in the same dollars.

export const TAX_YEAR = 2026;

// [upper limit of taxable income, rate]
export const FILING = {
  single: {
    label: 'Single',
    standard: 16100,
    brackets: [[12400, 0.10], [50400, 0.12], [105700, 0.22], [201775, 0.24],
               [256225, 0.32], [640600, 0.35], [Infinity, 0.37]],
  },
  married_jointly: {
    label: 'Married filing jointly',
    standard: 32200,
    brackets: [[24800, 0.10], [100800, 0.12], [211400, 0.22], [403550, 0.24],
               [512450, 0.32], [768700, 0.35], [Infinity, 0.37]],
  },
  married_separately: {
    label: 'Married filing separately',
    standard: 16100,
    brackets: [[12400, 0.10], [50400, 0.12], [105700, 0.22], [201775, 0.24],
               [256225, 0.32], [384350, 0.35], [Infinity, 0.37]],
  },
  head_of_household: {
    label: 'Head of household',
    standard: 24150,
    brackets: [[17700, 0.10], [67450, 0.12], [105700, 0.22], [201750, 0.24],
               [256200, 0.32], [640600, 0.35], [Infinity, 0.37]],
  },
};

// Mortgage interest is deductible on up to this much loan.
export const INTEREST_DEBT_LIMIT = { default: 750000, married_separately: 375000 };

/** Federal income tax on a taxable income. */
export function incomeTax(taxable, status) {
  let tax = 0, lower = 0;
  for (const [upper, rate] of FILING[status].brackets) {
    if (taxable <= lower) break;
    tax += (Math.min(taxable, upper) - lower) * rate;
    lower = upper;
  }
  return tax;
}

/** Rate on the next dollar of taxable income. */
export function marginalRate(taxable, status) {
  for (const [upper, rate] of FILING[status].brackets) if (taxable < upper) return rate;
  return 0.37;
}

/**
 * State and local tax (SALT) cap for a calendar year.
 * 2025: $40,000, rising 1% a year through 2029, reduced by 30% of income above
 * $500,000 (also rising 1% a year), never below $10,000. From 2030: $10,000.
 * Married filing separately: half of every amount.
 */
export function saltCap(year, income, status) {
  const half = status === 'married_separately' ? 0.5 : 1;
  const floor = 10000 * half;
  if (year >= 2030) return floor;
  const steps = Math.max(0, Math.min(year, 2029) - 2025);
  const cap = Math.round(40000 * 1.01 ** steps) * half;
  const threshold = Math.round(500000 * 1.01 ** steps) * half;
  return Math.max(floor, cap - 0.3 * Math.max(0, income - threshold));
}

/**
 * Share of mortgage insurance that is deductible (from 2026). It falls 10% for
 * each $1,000 (or part of it) of income above $100,000; $500 above $50,000 when
 * married filing separately.
 */
export function pmiDeductibleShare(year, income, status) {
  if (year < 2026) return 0;
  const sep = status === 'married_separately';
  const over = income - (sep ? 50000 : 100000);
  if (over <= 0) return 1;
  return Math.max(0, 1 - 0.1 * Math.ceil(over / (sep ? 500 : 1000)));
}

/**
 * Federal tax saved by owning in one year: tax as a renter minus tax as an owner.
 * Both sides take the larger of the standard deduction and their itemized total,
 * so the result is exact across bracket edges and never below zero.
 */
export function ownerTaxSaving({ year, income, status, stateIncomeTax = 0, otherItemized = 0,
                                 propertyTax, interest, avgBalance, pmi = 0 }) {
  const std = FILING[status].standard;
  const cap = saltCap(year, income, status);
  const limit = INTEREST_DEBT_LIMIT[status] ?? INTEREST_DEBT_LIMIT.default;
  const interestShare = avgBalance > limit ? limit / avgBalance : 1;
  const deductibleInterest = interest * interestShare;
  const deductiblePmi = pmi * pmiDeductibleShare(year, income, status);

  const renterItemized = Math.min(stateIncomeTax, cap) + otherItemized;
  const ownerItemized = Math.min(stateIncomeTax + propertyTax, cap) + otherItemized
                      + deductibleInterest + deductiblePmi;

  const renterDeduction = Math.max(std, renterItemized);
  const ownerDeduction = Math.max(std, ownerItemized);
  const renterTaxable = Math.max(0, income - renterDeduction);
  const ownerTaxable = Math.max(0, income - ownerDeduction);
  const saving = Math.max(0, incomeTax(renterTaxable, status) - incomeTax(ownerTaxable, status));

  return {
    saving,
    itemizes: ownerItemized > std,
    ownerItemized, renterItemized, standard: std, saltCap: cap,
    deductibleInterest, deductiblePmi,
    marginalRate: marginalRate(ownerTaxable, status),
  };
}
