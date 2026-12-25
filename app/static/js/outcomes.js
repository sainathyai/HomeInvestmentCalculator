// Range of outcomes: rerun the analysis with home appreciation and investment returns that
// vary year to year around the chosen averages. Pure and seeded, so a run is repeatable.

import { validate, calculate } from './engine.js';

/** Small seeded generator (mulberry32). Returns numbers in [0, 1). */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Standard normal draw (Box-Muller). */
export function normal(rand) {
  let u = 0;
  while (u === 0) u = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}

/** Value at quantile q (0..1) of a sorted array, with linear interpolation. */
export function quantile(sorted, q) {
  if (!sorted.length) return null;
  const i = (sorted.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
}

/**
 * Simulate. homeSd and investSd are yearly standard deviations in percent. A year's rate never
 * goes below -100%. Returns, per year, the 10th, 50th and 90th percentile of how far buying is
 * ahead (buyer minus renter net worth), and the share of runs where buying ends ahead.
 */
export function simulate(raw, { runs = 300, homeSd = 5, investSd = 15, seed = 1 } = {}) {
  const { values: p, errors } = validate(raw);
  if (Object.keys(errors).length) throw new Error('invalid inputs');
  const rand = rng(seed);
  const years = p.years;
  const draw = (mean, sd) => Math.max(-0.99, mean / 100 + (sd / 100) * normal(rand));
  const byYear = Array.from({ length: years }, () => []);
  let ahead = 0;
  for (let k = 0; k < runs; k++) {
    const home = [], invest = [];
    for (let y = 0; y < years; y++) { home.push(draw(p.home_appreciation, homeSd)); invest.push(draw(p.invest_return, investSd)); }
    const r = calculate(p, { home, invest });
    r.charts.net_worth_buy.forEach((b, i) => byYear[i].push(b - r.charts.net_worth_rent[i]));
    if (r.summary.difference > 0) ahead++;
  }
  byYear.forEach(a => a.sort((x, y) => x - y));
  return {
    years, runs,
    p10: byYear.map(a => quantile(a, 0.1)),
    p50: byYear.map(a => quantile(a, 0.5)),
    p90: byYear.map(a => quantile(a, 0.9)),
    chanceBuyAhead: ahead / runs,
  };
}
