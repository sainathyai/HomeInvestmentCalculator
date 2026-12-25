// Loan tab: interest vs principal, amortization schedule, option comparison, refinance check.
import { amortize, crossover, byYear, compareLoans, refinance } from './loan.js';

const $ = id => document.getElementById(id);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const IDS = ['A', 'B', 'C', 'D'];
const TERMS = ['10', '15', '20', '30'];

let h = null;          // helpers from app.js: chart, colors, baseOptions, markerLine, line, bar, fmt, fmtK, download
let ctx = null;        // { price, start, values, loan }
let options = [];      // [{ id, years, rate, points, downPct, extraMonthly, lumpSum, lumpYear, biweekly }]
let results = {};      // id -> compareLoans result
let focus = 'A';
let ipView = 'year';
const sched = { view: 'year', from: 1, to: 30, hit: null };

// ── Formatting ────────────────────────────────────────────────────
const dateOf = n => `${MONTHS[(n - 1) % 12]} ${ctx.start + Math.floor((n - 1) / 12)}`;
const span = months => {
  const y = Math.floor(months / 12), m = months % 12;
  return [y && `${y} yr${y === 1 ? '' : 's'}`, m && `${m} mo`].filter(Boolean).join(' ') || '0 mo';
};
const cents = n => (n < 0 ? '-$' : '$') + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const slot = id => IDS.indexOf(id);
const colorOf = id => h.colors().series[slot(id)];

// ── Option fields ─────────────────────────────────────────────────
const FIELDS = [
  { k: 'years', label: 'Term', type: 'term' },
  { k: 'rate', label: 'Rate (%)', min: 0, max: 20, step: 0.05 },
  { k: 'points', label: 'Points', min: 0, max: 5, step: 0.25 },
  { k: 'downPct', label: 'Down (%)', min: 0, max: 100, step: 1 },
  { k: 'extraMonthly', label: 'Extra each month ($)', min: 0, max: 1e6, step: 50 },
  { k: 'lumpSum', label: 'One-time lump sum ($)', min: 0, max: 1e8, step: 1000 },
  { k: 'lumpYear', label: 'Lump sum in year', min: 1, max: 30, step: 1, int: true },
  { k: 'biweekly', label: 'Biweekly payments', type: 'check' },
];

function fromInputs(values) {
  return { id: 'A', years: Number(values.loan_years), rate: Number(values.mortgage_rate), points: 0,
    downPct: Number(values.down_payment_pct), extraMonthly: 0, lumpSum: 0, lumpYear: 1, biweekly: false };
}

function readField(f, input, opt) {
  if (f.type === 'check') return { ok: true, v: input.checked };
  if (f.type === 'term') return { ok: true, v: Number(input.value) };
  const v = input.value.trim() === '' ? NaN : Number(input.value);
  const max = f.k === 'lumpYear' ? opt.years : f.max;
  const ok = Number.isFinite(v) && v >= f.min && v <= max && (!f.int || Number.isInteger(v));
  return { ok, v };
}

function optionCard(opt) {
  const card = el('div', { className: 'option-card' });
  card.dataset.id = opt.id;
  card.style.setProperty('--swatch', colorOf(opt.id));
  const head = el('div', { className: 'option-head' },
    el('span', { className: 'swatch', ariaHidden: 'true' }),
    el('strong', { textContent: `Option ${opt.id}` }),
    el('span', { className: 'option-tag', textContent: opt.id === 'A' ? 'Your loan' : '' }));
  if (opt.id !== 'A') {
    const rm = el('button', { type: 'button', className: 'btn-icon btn-remove', textContent: '×', title: 'Remove' });
    rm.setAttribute('aria-label', `Remove option ${opt.id}`);
    rm.addEventListener('click', () => removeOption(opt.id));
    head.append(rm);
  }
  const grid = el('div', { className: 'option-fields' });
  for (const f of FIELDS) {
    let input;
    if (f.type === 'term') {
      input = el('select', {}, ...TERMS.map(t => el('option', { value: t, textContent: `${t} years` })));
      input.value = String(opt.years);
    } else if (f.type === 'check') {
      input = el('input', { type: 'checkbox', checked: opt.biweekly });
    } else {
      input = el('input', { type: 'number', min: f.min, max: f.k === 'lumpYear' ? opt.years : f.max, step: f.step, value: opt[f.k] });
      input.inputMode = 'decimal';
    }
    input.dataset.k = f.k;
    const label = el('label', { className: f.type === 'check' ? 'opt-field check' : 'opt-field' });
    if (f.type === 'check') label.append(input, el('span', { textContent: f.label }));
    else label.append(el('span', { textContent: f.label }), input);
    grid.append(label);
  }
  card.append(head, grid);
  card.addEventListener('input', e => onOptionInput(opt.id, e.target));
  card.addEventListener('change', e => onOptionInput(opt.id, e.target));
  return card;
}

function onOptionInput(id, input) {
  const opt = options.find(o => o.id === id);
  const f = FIELDS.find(x => x.k === input.dataset.k);
  if (!opt || !f) return;
  const { ok, v } = readField(f, input, opt);
  input.closest('.opt-field').classList.toggle('has-error', !ok);
  if (!ok) return;            // keep the last valid value until the field is fixed
  opt[f.k] = v;
  if (f.k === 'years') {
    const ly = input.closest('.option-card').querySelector('[data-k=lumpYear]');
    ly.max = v;
    if (opt.lumpYear > v) { opt.lumpYear = v; ly.value = v; }
  }
  compute();
  drawCompare();
  if (id === focus) { drawInterestPrincipal(); drawSchedule(); }
}

function renderCards() {
  $('loanOptions').replaceChildren(...options.map(optionCard));
  $('btnAddOption').disabled = options.length >= 4;
  const sel = $('loanFocus');
  sel.replaceChildren(...options.map(o => el('option', { value: o.id, textContent: o.id === 'A' ? 'Option A (your loan)' : `Option ${o.id}` })));
  if (!options.some(o => o.id === focus)) focus = 'A';
  sel.value = focus;
}

function addOption() {
  if (options.length >= 4) return;
  const id = IDS.find(x => !options.some(o => o.id === x));
  const a = options[0];
  options.push({ ...a, id, years: a.years === 15 ? 30 : 15 });
  options.sort((x, y) => slot(x.id) - slot(y.id));
  renderCards(); compute(); drawCompare();
}

function removeOption(id) {
  options = options.filter(o => o.id !== id);
  renderCards(); compute(); drawCompare();
  drawInterestPrincipal(); drawSchedule();
}

function compute() {
  const list = compareLoans(ctx.price, options);
  results = Object.fromEntries(options.map((o, i) => [o.id, list[i]]));
}

const focused = () => results[focus] || results.A;

// ── Interest and principal ────────────────────────────────────────
function drawInterestPrincipal() {
  const c = h.colors(), s = focused().schedule;
  const cross = crossover(s.rows);
  const who = focus === 'A' ? 'your loan' : `option ${focus}`;
  $('crossNote').textContent = !s.months ? 'No loan to show.'
    : cross === 1 ? `From the first payment, more of each payment goes to principal than to interest (${who}).`
    : `Payment ${cross} (${dateOf(cross)}, year ${Math.ceil(cross / 12)}) is the first where more goes to principal than to interest (${who}). Before that, most of each payment is interest.`;
  document.querySelectorAll('[data-ipview]').forEach(b => b.setAttribute('aria-pressed', b.dataset.ipview === ipView));

  if (ipView === 'month') {
    const o = h.baseOptions('Each payment: interest and principal', { money: h.fmt });
    o.plugins.tooltip.callbacks.title = items => `Payment ${items[0].label} (${dateOf(Number(items[0].label))})`;
    o.plugins.tooltip.callbacks.label = ctx2 => ` ${ctx2.dataset.label}: ${cents(ctx2.parsed.y)}`;
    o.scales.x.title.text = 'Payment';
    o.scales.x.ticks.maxTicksLimit = 12;
    o.plugins.marker = cross > 1 ? { index: cross - 1, color: c.ink, text: c.ink, label: `Principal overtakes interest: payment ${cross}` } : null;
    h.chart('chartInterestPrincipal', {
      type: 'line', plugins: [h.markerLine],
      data: { labels: s.rows.map(r => r.n), datasets: [
        h.line('Interest', s.rows.map(r => r.interest), c.series[1]),
        h.line('Principal (with extra)', s.rows.map(r => r.principal + r.extra), c.series[0]),
      ] },
      options: o,
    });
  } else {
    const y = byYear(s.rows);
    const o = h.baseOptions('Each year’s payments: interest and principal', { stacked: true });
    o.plugins.marker = cross > 12 ? { index: Math.ceil(cross / 12) - 1, color: c.ink, text: c.ink, label: `Principal overtakes interest: year ${Math.ceil(cross / 12)}` } : null;
    h.chart('chartInterestPrincipal', {
      type: 'bar', plugins: [h.markerLine],
      data: { labels: y.map(r => r.year), datasets: [
        h.bar('Interest', y.map(r => r.interest), c.series[1], c, 'p'),
        h.bar('Principal (with extra)', y.map(r => r.principal + r.extra), c.series[0], c, 'p'),
      ] },
      options: o,
    });
  }
  const y = byYear(s.rows);
  let ci = 0, cp = 0;
  h.chart('chartCumulative', {
    type: 'line',
    data: { labels: y.map(r => r.year), datasets: [
      h.line('Interest paid so far', y.map(r => (ci += r.interest)), c.series[1]),
      h.line('Principal paid so far', y.map(r => (cp += r.principal + r.extra)), c.series[0]),
      h.line('Balance', y.map(r => r.balance), c.text, { borderDash: [5, 3] }),
    ] },
    options: h.baseOptions('Cumulative interest and principal, and the balance left'),
  });
}

// ── Amortization schedule ─────────────────────────────────────────
function scheduleRows() {
  const s = focused().schedule;
  const hasExtra = s.rows.some(r => r.extra > 0);
  if (sched.view === 'year') {
    const rows = byYear(s.rows).filter(r => r.year >= sched.from && r.year <= sched.to);
    const cols = [['Year', r => r.year], ['Calendar year', r => ctx.start + r.year - 1], ['Paid', r => r.paid, 1],
      ['Interest', r => r.interest, 1], ['Principal', r => r.principal, 1], ...(hasExtra ? [['Extra', r => r.extra, 1]] : []),
      ['Balance', r => r.balance, 1]];
    return { rows, cols, total: s.months };
  }
  const rows = s.rows.filter(r => r.year >= sched.from && r.year <= sched.to);
  const cols = [['Payment', r => r.n], ['Date', r => dateOf(r.n)], ['Paid', r => r.paid, 1], ['Interest', r => r.interest, 1],
    ['Principal', r => r.principal, 1], ...(hasExtra ? [['Extra', r => r.extra, 1]] : []), ['Balance', r => r.balance, 1]];
  return { rows, cols, total: s.months };
}

function drawSchedule() {
  const s = focused().schedule;
  const maxYear = Math.max(1, Math.ceil(s.months / 12));
  sched.to = Math.min(Math.max(sched.to, 1), maxYear);
  sched.from = Math.min(Math.max(sched.from, 1), sched.to);
  $('schedView').value = sched.view;
  $('schedFrom').value = sched.from; $('schedFrom').max = maxYear;
  $('schedTo').value = sched.to; $('schedTo').max = maxYear;
  $('schedFind').max = s.months || 1;
  $('schedTitle').textContent = focus === 'A' ? 'Amortization schedule' : `Amortization schedule, option ${focus}`;

  const { rows, cols } = scheduleRows();
  const tbl = $('schedTable');
  tbl.replaceChildren();
  const head = tbl.createTHead().insertRow();
  for (const [label] of cols) head.append(el('th', { textContent: label, scope: 'col' }));
  const body = tbl.createTBody();
  for (const r of rows) {
    const tr = body.insertRow();
    if (sched.view === 'month' && r.n === sched.hit) tr.className = 'row-hit';
    for (const [, f, money] of cols) tr.insertCell().textContent = money ? h.fmt(f(r)) : f(r);
  }
  const unit = sched.view === 'year' ? 'years' : 'payments';
  $('schedNote').textContent = !s.months ? 'No loan to show.'
    : `Showing ${rows.length} ${unit} (years ${sched.from} to ${sched.to}) of a loan paid off in ${span(s.months)}, with the last payment in ${dateOf(s.months)}. Payment 1 is January ${ctx.start}.`;
  const hit = tbl.querySelector('.row-hit');
  if (hit) $('schedScroll').scrollTop = hit.offsetTop - $('schedScroll').clientHeight / 2;
}

function findPayment() {
  const s = focused().schedule;
  const n = Number($('schedFind').value);
  const box = $('schedFind').closest('.tool');
  const ok = Number.isInteger(n) && n >= 1 && n <= s.months;
  box.classList.toggle('has-error', !ok);
  if (!ok) {
    $('schedNote').textContent = s.months ? `Enter a payment number from 1 to ${s.months}.` : 'No loan to show.';
    return;
  }
  const year = Math.ceil(n / 12);
  sched.view = 'month'; sched.hit = n;
  if (year < sched.from || year > sched.to) { sched.from = year; sched.to = Math.min(year + 4, Math.ceil(s.months / 12)); }
  drawSchedule();
}

function exportSchedule() {
  const { rows, cols } = scheduleRows();
  const esc = v => /[",]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v;
  const lines = [cols.map(c => esc(c[0])).join(','), ...rows.map(r => cols.map(([, f, money]) => money ? f(r).toFixed(2) : esc(f(r))).join(','))];
  h.download(`homedecide-schedule-${focus}-${sched.view}ly.csv`, 'text/csv', lines.join('\n'));
}

// ── Comparison ────────────────────────────────────────────────────
function drawCompare() {
  const c = h.colors();
  const list = options.map(o => [o, results[o.id]]);
  const best = Math.min(...list.filter(([, r]) => r.months).map(([, r]) => r.totalInterest));
  const rowsSpec = [
    ['Loan amount', r => h.fmt(r.principal)],
    ['Cash at closing (down + points)', r => h.fmt(r.cashAtClosing)],
    ['Monthly payment (principal and interest)', r => h.fmt(r.payment)],
    ['Paid each month, with extras', r => h.fmt(r.monthlyOutlay)],
    ['Total interest', r => h.fmt(r.totalInterest), r => r.months && r.totalInterest === best && list.length > 1],
    ['Paid off', r => r.months ? `${dateOf(r.months)} (${span(r.months)})` : 'No loan'],
    ['Interest saved vs A', (r, o) => o.id === 'A' ? '—' : r.interestSaved >= 0 ? h.fmt(r.interestSaved) : `${h.fmt(-r.interestSaved)} more`],
    ['Points pay for themselves', (r, o) => o.id === 'A' || r.pointsBreakeven === null ? '—'
      : Number.isNaN(r.pointsBreakeven) ? 'Needs A’s term and down'
      : r.pointsBreakeven === Infinity || r.pointsBreakeven > r.months ? 'Never'
      : `Month ${r.pointsBreakeven} (${dateOf(r.pointsBreakeven)})`],
  ];
  const tbl = $('compareTable');
  tbl.replaceChildren();
  const head = tbl.createTHead().insertRow();
  head.append(el('th', { scope: 'col', textContent: '' }));
  for (const [o] of list) {
    const th = el('th', { scope: 'col' }, el('span', { className: 'swatch', ariaHidden: 'true' }), ` Option ${o.id}`);
    th.style.setProperty('--swatch', colorOf(o.id));
    head.append(th);
  }
  const body = tbl.createTBody();
  for (const [label, f, isBest] of rowsSpec) {
    const tr = body.insertRow();
    tr.append(el('th', { scope: 'row', textContent: label }));
    for (const [o, r] of list) {
      const td = tr.insertCell();
      td.textContent = f(r, o);
      if (isBest?.(r)) { td.className = 'best'; td.title = 'Lowest total interest'; }
    }
  }

  const maxYears = Math.max(1, ...list.map(([, r]) => Math.ceil(r.months / 12)));
  const labels = Array.from({ length: maxYears + 1 }, (_, i) => i);
  const datasets = list.map(([o, r]) => {
    const y = byYear(r.schedule.rows);
    const data = labels.map(i => i === 0 ? r.principal : i <= y.length ? y[i - 1].balance : null);
    return h.line(`Option ${o.id}`, data, colorOf(o.id), { borderDash: slot(o.id) % 2 ? [6, 3] : [] });
  });
  const opt = h.baseOptions('Loan balance by option');
  opt.plugins.tooltip.callbacks.title = items => items[0].label === '0' ? 'Start' : `End of year ${items[0].label}`;
  h.chart('chartCompare', { type: 'line', data: { labels, datasets }, options: opt });
}

// ── Refinance ─────────────────────────────────────────────────────
function baseSchedule() {
  const v = ctx.values;
  return amortize({ principal: ctx.loan, rate: Number(v.mortgage_rate), months: Number(v.loan_years) * 12 });
}

function refiDefaults() {
  const term = Number(ctx.values.loan_years);
  const year = Math.max(1, Math.min(5, term - 1));
  const bal = baseSchedule().rows[year * 12 - 1]?.balance || 0;
  $('refiYear').value = year;
  $('refiYear').max = term - 1;
  $('refiRate').value = Math.max(0, Math.round((Number(ctx.values.mortgage_rate) - 1) * 100) / 100);
  $('refiTerm').value = String(term);
  $('refiCost').value = Math.round(bal * 0.03 / 100) * 100;
}

function drawRefi() {
  const term = Number(ctx.values.loan_years);
  const checks = [
    ['refiYear', v => Number.isInteger(v) && v >= 1 && v < term],
    ['refiRate', v => v >= 0 && v <= 20],
    ['refiCost', v => v >= 0 && v <= 1e7],
  ];
  let bad = false;
  for (const [id, ok] of checks) {
    const raw = $(id).value.trim();
    const v = Number(raw);
    const good = raw !== '' && Number.isFinite(v) && ok(v);
    $(id).closest('.tool').classList.toggle('has-error', !good);
    bad ||= !good;
  }
  const out = ['mRefiBalance', 'mRefiPayment', 'mRefiSave', 'mRefiBreakeven'];
  if (bad) { out.forEach(id => { $(id).textContent = '—'; }); $('refiNote').textContent = `Check the highlighted fields. Refinance year must be 1 to ${term - 1}.`; return; }

  const year = Number($('refiYear').value);
  const base = baseSchedule();
  const balance = base.rows[year * 12 - 1].balance;
  const r = refinance({ balance, currentRate: Number(ctx.values.mortgage_rate), remainingMonths: term * 12 - year * 12,
    newRate: Number($('refiRate').value), newYears: Number($('refiTerm').value), closingCosts: Number($('refiCost').value) });
  const at = year * 12 + 1;
  $('mRefiBalance').textContent = h.fmt(balance);
  $('mRefiPayment').textContent = `${h.fmt(r.currentPayment)} → ${h.fmt(r.newPayment)}`;
  $('mRefiSave').textContent = r.monthlySavings >= 0 ? h.fmt(r.monthlySavings) : `${h.fmt(-r.monthlySavings)} more`;
  $('mRefiBreakeven').textContent = r.breakevenMonth === null ? 'Never' : `${span(r.breakevenMonth)}`;

  const life = r.lifetimeChange;
  const termNote = r.termChange > 0 ? ` The new loan runs ${span(r.termChange)} longer than what is left on the current one.`
    : r.termChange < 0 ? ` The new loan ends ${span(-r.termChange)} sooner than the current one.` : '';
  const be = r.breakevenMonth === null ? 'The new payment is not lower, so the closing costs are never earned back.'
    : `The closing costs are earned back after ${span(r.breakevenMonth)} (${dateOf(at + r.breakevenMonth - 1)}), if you keep the loan that long.`;
  $('refiNote').textContent = `Refinancing in ${dateOf(at)}: ${be} Over the life of the loans, interest plus closing costs come to ${h.fmt(Math.abs(life))} ${life <= 0 ? 'less' : 'more'} than staying put (${h.fmt(r.newInterest)} new interest + ${h.fmt(Number($('refiCost').value))} costs vs ${h.fmt(r.interestLeft)} left on the current loan).${termNote}`;
}

// ── Wiring ────────────────────────────────────────────────────────
export function setupLoan(helpers) {
  h = helpers;
  $('btnAddOption').addEventListener('click', addOption);
  $('loanFocus').addEventListener('change', e => {
    focus = e.target.value; sched.hit = null;
    drawInterestPrincipal(); drawSchedule();
  });
  document.querySelectorAll('[data-ipview]').forEach(b => b.addEventListener('click', () => {
    ipView = b.dataset.ipview; drawInterestPrincipal();
  }));
  $('schedView').addEventListener('change', e => { sched.view = e.target.value; drawSchedule(); });
  $('schedFrom').addEventListener('change', e => { sched.from = Number(e.target.value) || 1; if (sched.from > sched.to) sched.to = sched.from; drawSchedule(); });
  $('schedTo').addEventListener('change', e => { sched.to = Number(e.target.value) || 1; if (sched.to < sched.from) sched.from = sched.to; drawSchedule(); });
  $('btnSchedFind').addEventListener('click', findPayment);
  $('schedFind').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); findPayment(); } });
  $('btnSchedCSV').addEventListener('click', exportSchedule);
  for (const id of ['refiYear', 'refiRate', 'refiTerm', 'refiCost']) $(id).addEventListener('input', drawRefi);
}

/** New analysis: option A follows the inputs; options B to D are kept. */
export function initLoan(values, summary) {
  ctx = { price: Number(values.home_price), start: summary.start_year, values, loan: summary.loan_amount };
  const a = fromInputs(values);
  if (!options.length) options = [a, { ...a, id: 'B', years: a.years === 15 ? 30 : 15 }];
  else options[0] = a;
  for (const o of options) if (o.lumpYear > o.years) o.lumpYear = o.years;
  sched.view = 'year'; sched.from = 1; sched.to = a.years; sched.hit = null;
  const empty = ctx.loan <= 0;
  $('loanEmpty').classList.toggle('hidden', !empty);
  $('loanBody').classList.toggle('hidden', empty);
  renderCards();
  if (!empty) refiDefaults();
}

/** Draw the whole tab (called when the tab opens, and after a theme change). */
export function renderLoan() {
  if (!ctx || ctx.loan <= 0) return;
  renderCards();       // swatch colours follow the theme
  compute();
  drawInterestPrincipal();
  drawSchedule();
  drawCompare();
  drawRefi();
}
