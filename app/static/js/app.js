import { analyze, INPUTS } from './engine.js';
import { palette, draw, resize, disposeAll, setHandlers, yearOption, tornadoOption } from './charts.js';
import { FORM_FIELDS, toQuery, fromQuery, withDefaults, changedFields, nonDefaultFields } from './state.js';
import { setupLoan, initLoan, renderLoan } from './loan-ui.js';
import { setupScenarios, renderScenarios, copy } from './scenarios-ui.js';
import { printReport } from './report.js';
import { simulate } from './outcomes.js';

const $ = id => document.getElementById(id);
const html = document.documentElement;

// ── Theme ─────────────────────────────────────────────────────────
html.setAttribute('data-theme', localStorage.getItem('hd-theme') ||
  (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
$('themeToggle').addEventListener('click', () => {
  const next = html.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
  html.setAttribute('data-theme', next);
  localStorage.setItem('hd-theme', next);
  if (lastResult) { disposeAll(); rendered = new Set(); renderTab(activeTab); }
});

// ── Formatting ────────────────────────────────────────────────────
const fmt = n => (n < 0 ? '-$' : '$') + Math.abs(Math.round(n)).toLocaleString('en-US');
const fmtK = n => {
  const a = Math.abs(n), s = n < 0 ? '-$' : '$';
  if (a >= 1e6) return s + (a / 1e6).toFixed(a >= 1e7 ? 0 : 1) + 'M';
  if (a >= 1e3) return s + Math.round(a / 1e3) + 'k';
  return fmt(n);
};
const pctLabel = v => parseFloat(v).toFixed(1) + '%';
const STATUS_LABEL = {
  single: 'Single', married_jointly: 'Married jointly',
  married_separately: 'Married separately', head_of_household: 'Head of household',
};

// ── Form ──────────────────────────────────────────────────────────
const form = $('calcForm');
const ESSENTIALS = ['home_price', 'down_payment_pct', 'mortgage_rate', 'loan_years',
                    'monthly_rent', 'years', 'income', 'filing_status'];

const SLIDERS = {
  down_payment_pct:    ['lbl_down',  v => v + '%'],
  pmi_rate:            ['lbl_pmi',   pctLabel],
  property_tax_rate:   ['lbl_ptax',  pctLabel],
  assessment_cap_pct:  ['lbl_acap',  v => Number(v) === 0 ? 'None' : v + '%/yr'],
  insurance_inflation: ['lbl_insg',  pctLabel],
  hoa_inflation:       ['lbl_hoag',  pctLabel],
  maintenance_pct:     ['lbl_maint', pctLabel],
  rent_inflation:      ['lbl_rinf',  pctLabel],
  home_appreciation:   ['lbl_appr',  pctLabel],
  invest_return:       ['lbl_inv',   pctLabel],
  closing_costs_pct:   ['lbl_close', pctLabel],
  selling_costs_pct:   ['lbl_sell',  pctLabel],
  years:               ['lbl_years', v => v + (Number(v) === 1 ? ' yr' : ' yrs')],
};

const formValues = () => Object.fromEntries(new FormData(form).entries());

function refreshLabels() {
  for (const [name, [id, f]] of Object.entries(SLIDERS)) $(id).textContent = f(form.elements[name].value);
  const down = Number(form.elements.down_payment_pct.value);
  const price = Number(form.elements.home_price.value) || 0;
  $('hintDown').textContent = price ? `${fmt(price * down / 100)} up front` : '';
  const pmi = down < 20;
  $('pmiField').hidden = !pmi;
  $('pmiRemovalField').hidden = !pmi;
  const n = nonDefaultFields(formValues()).filter(k => !ESSENTIALS.includes(k)).length;
  $('advCount').textContent = n ? `(${n} changed)` : '';
}

function setForm(values) {
  for (const k of FORM_FIELDS) if (form.elements[k] && values[k] !== undefined) form.elements[k].value = values[k];
  refreshLabels();
}

function showErrors(errors, focus = true) {
  form.querySelectorAll('.field-error').forEach(el => el.remove());
  form.querySelectorAll('.field.has-error').forEach(el => el.classList.remove('has-error'));
  const names = Object.keys(errors);
  for (const name of names) {
    const field = form.elements[name]?.closest('.field');
    if (!field) continue;
    field.classList.add('has-error');
    if (field.closest('#advanced')) $('advanced').open = true;
    field.appendChild(Object.assign(document.createElement('p'), { className: 'field-error', textContent: errors[name] }));
  }
  const box = $('formError');
  box.textContent = names.length ? `Please fix ${names.length === 1 ? 'the highlighted field' : `the ${names.length} highlighted fields`}.` : '';
  box.classList.toggle('hidden', !names.length);
  if (names.length && focus) form.elements[names[0]]?.focus();
}

// ── Views and history ─────────────────────────────────────────────
let lastValues = null;   // values of the analysis on screen
let lastResult = null;

function placeForm(where) {
  const home = where === 'editor' ? $('formHomeEditor') : $('formHomeStart');
  if (form.parentElement !== home) home.appendChild(form);
  form.classList.toggle('in-editor', where === 'editor');
}

function showStart() {
  closeEditor();
  placeForm('start');
  form.querySelectorAll('.field.changed').forEach(f => f.classList.remove('changed'));
  $('startView').classList.remove('hidden');
  $('analysisView').classList.add('hidden');
  $('btnStartOver').classList.add('hidden');
  document.title = 'HomeDecide — Buy vs Rent Calculator';
}

function showAnalysis() {
  placeForm('editor');
  $('startView').classList.add('hidden');
  $('analysisView').classList.remove('hidden');
  $('btnStartOver').classList.remove('hidden');
}

/** Validate and show the analysis. mode: 'push' (new history entry), 'replace', or 'none'. */
function run(raw, mode, { quiet = false } = {}) {
  const outcome = analyze(raw);
  showErrors(outcome.ok ? {} : outcome.errors, !quiet);
  if (!outcome.ok) return false;
  lastValues = withDefaults(raw);
  lastResult = outcome.result;
  const url = '?' + toQuery(lastValues) + location.hash;
  if (mode === 'push') history.pushState({ analysis: true }, '', url);
  if (mode === 'replace') history.replaceState({ analysis: true }, '', url);
  showAnalysis();
  renderResults(lastResult);
  trackChanges();
  return true;
}

form.addEventListener('submit', e => {
  e.preventDefault();
  const inEditor = form.classList.contains('in-editor');
  if (run(formValues(), inEditor ? 'replace' : 'push')) {
    if (inEditor) closeEditor();
    else window.scrollTo({ top: 0 });
  }
});

function loadFromUrl() {
  const raw = fromQuery(location.search);
  if (!raw) { showStart(); return; }
  setForm(withDefaults(raw));
  if (!run(raw, 'none')) showStart();
}
window.addEventListener('popstate', loadFromUrl);

$('btnStartOver').addEventListener('click', () => {
  setForm(withDefaults({}));
  showErrors({});
  history.pushState({}, '', location.pathname);
  showStart();
  window.scrollTo({ top: 0 });
});

// ── Edit panel ────────────────────────────────────────────────────
const editor = $('editor');
const editorOpen = () => !editor.hidden;
let returnFocus = null;

function openEditor(field) {
  returnFocus = document.activeElement;
  editor.hidden = false;
  $('scrim').classList.remove('hidden');
  document.body.classList.add('editor-open');
  const target = field && form.elements[field];
  if (target) {
    if (target.closest('#advanced')) $('advanced').open = true;
    const f = target.closest('.field');
    f.scrollIntoView({ block: 'center' });
    f.classList.add('flash');
    setTimeout(() => f.classList.remove('flash'), 1200);
    target.focus({ preventScroll: true });
  } else {
    $('btnCloseEditor').focus();
  }
}

function closeEditor() {
  if (!editorOpen()) return;
  editor.hidden = true;
  $('scrim').classList.add('hidden');
  document.body.classList.remove('editor-open');
  returnFocus?.focus?.();
}

$('btnEdit').addEventListener('click', () => openEditor());
$('btnCloseEditor').addEventListener('click', closeEditor);
$('scrim').addEventListener('click', closeEditor);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && editorOpen()) closeEditor(); });

function trackChanges() {
  if (!lastValues || !form.classList.contains('in-editor')) return;
  const changed = changedFields(formValues(), lastValues);
  form.querySelectorAll('.field').forEach(f => f.classList.remove('changed'));
  for (const k of changed) form.elements[k]?.closest('.field')?.classList.add('changed');
  const n = changed.length;
  $('btnRecalc').disabled = n === 0;
  $('btnReset').disabled = n === 0;
  $('btnRecalc').textContent = n ? `Recalculate (${n} change${n === 1 ? '' : 's'})` : 'Recalculate';
}

form.addEventListener('input', () => { refreshLabels(); trackChanges(); scheduleLive(); });

// Optional live mode (D4 b): recalculate shortly after typing stops, in place.
let liveTimer = null;
$('liveToggle').checked = localStorage.getItem('hd-live') === '1';
$('liveToggle').addEventListener('change', e => { localStorage.setItem('hd-live', e.target.checked ? '1' : '0'); scheduleLive(); });
function scheduleLive() {
  if (!$('liveToggle').checked || !form.classList.contains('in-editor')) return;
  clearTimeout(liveTimer);
  liveTimer = setTimeout(() => { if (changedFields(formValues(), lastValues).length) run(formValues(), 'replace', { quiet: true }); }, 350);
}
form.addEventListener('change', () => { refreshLabels(); trackChanges(); });
$('btnReset').addEventListener('click', () => { setForm(lastValues); showErrors({}); trackChanges(); });

// ── Input chips ───────────────────────────────────────────────────
function chipText(k, v) {
  switch (k) {
    case 'home_price': return `Price ${fmtK(Number(v))}`;
    case 'down_payment_pct': return `${v}% down`;
    case 'mortgage_rate': return `${Number(v)}% rate`;
    case 'loan_years': return `${v}-yr loan`;
    case 'monthly_rent': return `Rent ${fmt(Number(v))}/mo`;
    case 'years': return `${v} yrs`;
    case 'income': return `Income ${fmtK(Number(v))}`;
    case 'filing_status': return STATUS_LABEL[v];
    default: {
      const el = form.elements[k];
      const label = (el?.closest('.field')?.querySelector('label')?.childNodes[0]?.textContent || k)
        .replace(/\s*\(.*\)\s*$/, '').trim();
      const shown = el?.tagName === 'SELECT' ? [...el.options].find(o => o.value === String(v))?.text
        : SLIDERS[k] ? SLIDERS[k][1](v) : fmt(Number(v));
      return `${label}: ${shown}`;
    }
  }
}

/** An input's value without its label, for tables and lists. */
function valueText(k, v) {
  switch (k) {
    case 'home_price': case 'income': return fmt(Number(v));
    case 'down_payment_pct': return `${v}%`;
    case 'mortgage_rate': return `${Number(v)}%`;
    case 'loan_years': return `${v} years`;
    case 'monthly_rent': return `${fmt(Number(v))}/mo`;
    case 'years': return `${v} years`;
    case 'filing_status': return STATUS_LABEL[v];
    default: return chipText(k, v).replace(/^.*?:\s*/, '');
  }
}

const chipKeys = values => [...ESSENTIALS, ...nonDefaultFields(values).filter(k => !ESSENTIALS.includes(k))];

function renderChips(values) {
  const box = $('chips');
  box.replaceChildren();
  for (const k of chipKeys(values)) {
    const b = Object.assign(document.createElement('button'), { type: 'button', className: 'chip', textContent: chipText(k, values[k]) });
    if (!ESSENTIALS.includes(k)) b.classList.add('chip-custom');
    b.title = 'Edit this input';
    b.addEventListener('click', () => openEditor(k));
    box.appendChild(b);
  }
}

// ── Tabs ──────────────────────────────────────────────────────────
const TABS = ['overview', 'networth', 'costs', 'loan', 'taxes', 'years', 'scenarios'];
let activeTab = TABS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'overview';

function selectTab(name, focus = false) {
  activeTab = name;
  for (const t of TABS) {
    const on = t === name;
    const tab = $('tab-' + t);
    tab.setAttribute('aria-selected', on);
    tab.tabIndex = on ? 0 : -1;
    $('panel-' + t).hidden = !on;
  }
  if (focus) $('tab-' + name).focus();
  history.replaceState(history.state, '', location.search + (name === 'overview' ? '' : '#' + name));
  renderTab(name);
}

document.querySelectorAll('[role=tab]').forEach(tab => {
  tab.addEventListener('click', () => selectTab(tab.dataset.tab));
  tab.addEventListener('keydown', e => {
    const i = TABS.indexOf(tab.dataset.tab);
    const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: TABS.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    selectTab(TABS[(next + TABS.length) % TABS.length], true);
  });
});

// ── Charts ────────────────────────────────────────────────────────
// Filters shared by every year chart: range, detail, side, today's dollars.
const view = { from: 1, to: 30, years: 30, monthly: false, side: 'both', real: false, infl: 3 };
let rendered = new Set();
let hoverYear = null, pinnedYear = null;

const deflate = x => (view.real ? (1 + view.infl / 100) ** -x : 1);
/** [x, y] points: x in years (months are twelfths), y deflated when "today's dollars" is on. */
const pts = (arr, perYear = 1) => arr.map((v, i) => { const x = (i + 1) / perYear; return [x, v * deflate(x)]; });
const zoomRange = () => [view.from === 1 ? 0 : view.from - 0.5, view.to === view.years ? view.years + 0.5 : view.to + 0.5];

function common(r) {
  return { startYear: r.summary.start_year, xMax: r.summary.years + 0.5, zoom: zoomRange(), side: view.side, fmt, money: fmtK };
}

function breakevenNote(r) {
  const m = r.summary.breakeven_month;
  if (!m) return null;
  return x => (Math.ceil(x - 1e-6) === Math.ceil(m / 12)
    ? 'Break-even: from here on, the home equity left after selling costs, plus what the buyer invested, stays above what the renter invested.'
    : '');
}

function netWorthChart(id, r) {
  const c = palette(), s = r.summary;
  const m = view.monthly;
  const buy = m ? pts(r.charts.monthly.net_worth_buy, 12) : pts(r.charts.net_worth_buy);
  const rent = m ? pts(r.charts.monthly.net_worth_rent, 12) : pts(r.charts.net_worth_rent);
  draw(id, yearOption({
    ...common(r), slider: true,
    title: `Net worth over time${view.real ? ' (today’s dollars)' : ''}`,
    series: [
      { name: 'Buy', data: buy, color: c.series[0], side: 'buy' },
      { name: 'Rent and invest', data: rent, color: c.series[1], dash: true, side: 'rent' },
    ],
    markLines: s.breakeven_month ? [{ x: s.breakeven_month / 12, label: `Break-even: year ${s.breakeven_year}` }] : [],
    note: breakevenNote(r),
  }), { group: true });
}

/** Keep the points on one side of zero; a point next to that side becomes 0 so the area closes. */
const side = (data, on) => data.map(([x, y], i) => [x,
  on(y) ? y : (data[i - 1] && on(data[i - 1][1])) || (data[i + 1] && on(data[i + 1][1])) ? 0 : null]);

function gapChart(id, r) {
  const c = palette();
  const m = view.monthly;
  const buy = m ? r.charts.monthly.net_worth_buy : r.charts.net_worth_buy;
  const rent = m ? r.charts.monthly.net_worth_rent : r.charts.net_worth_rent;
  const data = pts(buy.map((v, i) => v - rent[i]), m ? 12 : 1);
  draw(id, yearOption({
    ...common(r),
    title: 'How far buying is ahead (below zero, renting is ahead)',
    hideZero: true,
    // Two areas split at zero, so each side keeps its own colour and legend entry.
    series: [
      { name: 'Buying ahead', data: side(data, y => y > 0), kind: 'area', color: c.gapBuy },
      { name: 'Renting ahead', data: side(data, y => y <= 0), kind: 'area', color: c.gapRent },
    ],
    note: breakevenNote(r),
  }), { group: true });
}

// Range of outcomes: rerun with yearly ups and downs in appreciation and returns.
let rangeTimer = null;
function rangeSpread() {
  const read = id => {
    const e = $(id), v = Number(e.value), ok = e.value !== '' && v >= 0 && v <= 50;
    e.closest('.tool').classList.toggle('has-error', !ok);
    return ok ? v : null;
  };
  const home = read('sdHome'), invest = read('sdInvest');
  return home == null || invest == null ? null : { home, invest };
}

function rangeChart() {
  const sd = rangeSpread();
  if (!lastValues || !sd) { $('rangeNote').textContent = 'Spreads must be between 0 and 50.'; return; }
  const RUNS = 300;
  $('rangeNote').textContent = `Running ${RUNS} simulations…`;
  clearTimeout(rangeTimer);
  rangeTimer = setTimeout(() => {
    const r = lastResult, out = simulate(lastValues, { runs: RUNS, homeSd: sd.home, investSd: sd.invest, seed: 1 });
    const c = palette();
    const lo = pts(out.p10), mid = pts(out.p50), hi = pts(out.p90);
    const plain = pts(r.charts.net_worth_buy.map((v, i) => v - r.charts.net_worth_rent[i]));
    draw('chartRange', yearOption({
      ...common(r), title: `Range of outcomes: how far buying is ahead${view.real ? ' (today’s dollars)' : ''}`,
      series: [
        { name: '10th percentile', data: lo, color: c.series[0], width: 1, stack: 'band', legend: false, tip: false, focus: 'none' },
        { name: 'Middle 80% of runs', data: hi.map(([x, y], i) => [x, y - lo[i][1]]),
          tipText: hi.map(([, y], i) => `${fmtK(lo[i][1])} to ${fmtK(y)}`), kind: 'area', stack: 'band', opacity: 0.18, color: c.series[0], width: 1, focus: 'none' },
        { name: 'Median run', data: mid, color: c.series[0], width: 2.5, z: 4, focus: 'none' },
        { name: 'Your averages', data: plain, color: c.ink, dash: true, z: 5, focus: 'none' },
      ],
    }), { group: true });
    const pct = Math.round(out.chanceBuyAhead * 100);
    $('rangeNote').textContent = `In ${pct}% of ${RUNS} runs, buying ends ahead after ${out.years} years. The shaded band holds the middle 80% of runs.`;
  }, 30);
}
['sdHome', 'sdInvest'].forEach(id => $(id).addEventListener('input', () => {
  clearTimeout(rangeTimer);
  rangeTimer = setTimeout(rangeChart, 400);
}));

const SENS = [
  ['home_appreciation', 'Home appreciation', 1, 'pt'],
  ['invest_return', 'Investment return', 1, 'pt'],
  ['mortgage_rate', 'Mortgage rate', 1, 'pt'],
  ['rent_inflation', 'Rent growth', 1, 'pt'],
  ['monthly_rent', 'Rent', 0.1, 'rel'],
  ['home_price', 'Home price', 0.1, 'rel'],
  ['property_tax_rate', 'Property tax rate', 0.5, 'pt'],
  ['maintenance_pct', 'Maintenance', 0.5, 'pt'],
  ['selling_costs_pct', 'Selling costs', 2, 'pt'],
  ['down_payment_pct', 'Down payment', 10, 'pt'],
];

/** Move each input down and up by its step, keep the rest, and see how the end result moves. */
function sensitivity(values) {
  const base = analyze(values).result.summary.difference;
  return SENS.map(([k, label, step, kind]) => {
    const v = Number(values[k]), { min, max } = INPUTS[k];
    const lo = Math.max(min, kind === 'rel' ? v * (1 - step) : v - step);
    const hi = Math.min(max, kind === 'rel' ? v * (1 + step) : v + step);
    const at = x => { const o = analyze({ ...values, [k]: x }); return o.ok ? o.result.summary.difference - base : 0; };
    const txt = x => (kind === 'rel' ? fmtK(x) : `${Math.round(x * 100) / 100}%`);
    return { label, low: Math.round(at(lo)), high: Math.round(at(hi)), lowText: txt(lo), highText: txt(hi) };
  }).sort((a, b) => Math.max(Math.abs(b.low), Math.abs(b.high)) - Math.max(Math.abs(a.low), Math.abs(a.high)));
}

const TAB_RENDER = {
  overview(r) { netWorthChart('chartOverview', r); },
  networth(r) {
    const c = palette();
    netWorthChart('chartNetWorth', r);
    gapChart('chartGap', r);
    rangeChart();
    draw('chartHomeVsMortgage', yearOption({
      ...common(r), title: 'Home value, loan balance and equity',
      series: [
        { name: 'Home value', data: pts(r.charts.home_value), color: c.series[2] },
        { name: 'Loan balance', data: pts(r.charts.mortgage_balance), color: c.series[1], dash: true },
        { name: 'Equity', data: pts(r.charts.equity), kind: 'area', color: c.series[0] },
      ],
    }), { group: true });
    const rows = sensitivity(lastValues);
    draw('chartSensitivity', tornadoOption({
      title: 'Which inputs move the result most', rows, fmt: v => (v >= 0 ? '+' : '') + fmtK(v), money: fmtK,
      lowName: 'Input lower', highName: 'Input higher',
    }));
    $('chartSensitivity').style.height = `${110 + rows.length * 30}px`;
    resize(['chartSensitivity']);
  },
  costs(r) {
    const c = palette(), m = view.monthly;
    draw('chartMonthlyCosts', yearOption({
      ...common(r), title: `Monthly cost after tax savings${m ? '' : ' (yearly average)'}${view.real ? ', today’s dollars' : ''}`,
      series: [
        { name: 'Owning', data: m ? pts(r.charts.monthly.cost_buy, 12) : pts(r.charts.monthly_cost_buy), color: c.series[0], side: 'buy' },
        { name: 'Renting', data: m ? pts(r.charts.monthly.cost_rent, 12) : pts(r.charts.monthly_cost_rent), color: c.series[1], dash: true, side: 'rent' },
      ],
    }), { group: true });
    const parts = [
      ['Interest', b => b.interest], ['Principal', b => b.principal], ['Property tax', b => b.property_tax],
      ['Insurance', b => b.insurance], ['HOA and utilities', b => b.hoa + b.utilities],
      ['Maintenance', b => b.maintenance], ['PMI', b => b.pmi],
    ];
    const series = parts
      .map(([name, f], i) => ({ name, kind: 'area', stack: 'own', side: 'buy', color: c.series[i], data: pts(r.annual_buyer.map(b => f(b) / 12)) }))
      .filter(s => s.data.some(([, v]) => v !== 0));
    series.push({ name: 'Owning after tax savings', data: pts(r.annual_buyer.map(b => b.total / 12)), color: c.ink, side: 'buy', z: 5 });
    series.push({ name: 'Rent', data: pts(r.charts.monthly_cost_rent), color: c.text, dash: true, side: 'rent', z: 5 });
    draw('chartCostBreakdown', yearOption({ ...common(r), title: 'Where each month of owning goes (yearly average)', series }), { group: true });
  },
  loan() { renderLoan(); },
  taxes(r) {
    const c = palette();
    const series = [{ name: 'Federal tax saved', kind: 'bar', data: pts(r.charts.tax_savings), color: c.series[2] }];
    if (r.charts.pmi_payments.some(v => v > 0)) series.push({ name: 'PMI paid', kind: 'bar', data: pts(r.charts.pmi_payments), color: c.series[1] });
    draw('chartTaxPMI', yearOption({ ...common(r), title: 'Tax savings and PMI by year', series }), { group: true });
  },
  years() {},
  scenarios() { renderScenarios(); },
};

function renderTab(name) {
  if (!lastResult) return;
  if (!rendered.has(name)) { rendered.add(name); TAB_RENDER[name](lastResult); }
  resize([...$('panel-' + name).querySelectorAll('.chart')].map(e => e.id));
}

/** Filters changed: redraw the open tab now, the others when they open. */
function refreshCharts() { rendered = new Set(); renderTab(activeTab); }

// ── Filters ───────────────────────────────────────────────────────
function setupFilters(years) {
  if (view.years !== years) { view.years = years; view.from = 1; view.to = years; }
  const opts = () => Array.from({ length: years }, (_, i) => Object.assign(document.createElement('option'), { value: i + 1, textContent: i + 1 }));
  $('fFrom').replaceChildren(...opts()); $('fTo').replaceChildren(...opts());
  $('fFrom').value = view.from; $('fTo').value = view.to;
}

$('fFrom').addEventListener('change', e => { view.from = Number(e.target.value); if (view.to < view.from) { view.to = view.from; $('fTo').value = view.to; } refreshCharts(); });
$('fTo').addEventListener('change', e => { view.to = Number(e.target.value); if (view.from > view.to) { view.from = view.to; $('fFrom').value = view.from; } refreshCharts(); });
$('fSide').addEventListener('change', e => { view.side = e.target.value; refreshCharts(); });
document.querySelectorAll('[data-fview]').forEach(b => b.addEventListener('click', () => {
  view.monthly = b.dataset.fview === 'month';
  document.querySelectorAll('[data-fview]').forEach(x => x.setAttribute('aria-pressed', x === b));
  refreshCharts();
}));
$('fReal').addEventListener('change', e => { view.real = e.target.checked; refreshCharts(); showReadout(hoverYear ?? pinnedYear); });
$('fInfl').addEventListener('input', e => {
  const v = Number(e.target.value);
  const ok = e.target.value !== '' && v >= 0 && v <= 15;
  e.target.closest('.tool').classList.toggle('has-error', !ok);
  if (!ok) return;
  view.infl = v;
  if (view.real) { refreshCharts(); showReadout(hoverYear ?? pinnedYear); }
});
$('btnResetFilters').addEventListener('click', () => {
  Object.assign(view, { from: 1, to: view.years, monthly: false, side: 'both', real: false });
  $('fFrom').value = 1; $('fTo').value = view.years; $('fSide').value = 'both'; $('fReal').checked = false;
  document.querySelectorAll('[data-fview]').forEach(x => x.setAttribute('aria-pressed', x.dataset.fview === 'year'));
  refreshCharts();
});

// ── Tracing a year across charts, tables and the readout ─────────
setHandlers({
  hover: x => setHover(x == null ? null : Math.max(1, Math.ceil(x - 1e-6))),
  pin: () => { if (hoverYear) pinYear(hoverYear === pinnedYear ? null : hoverYear); },
  zoom: (start, end) => {
    view.from = Math.min(view.years, Math.max(1, Math.round(start + 0.5)));
    view.to = Math.max(view.from, Math.min(view.years, Math.round(end - 0.5)));
    $('fFrom').value = view.from; $('fTo').value = view.to;
    rendered = new Set([activeTab]);   // other tabs pick up the range when opened
  },
});

function markRows(cls, year) {
  document.querySelectorAll('tr.' + cls).forEach(tr => tr.classList.remove(cls));
  if (year) document.querySelectorAll(`tr[data-year="${year}"]`).forEach(tr => tr.classList.add(cls));
}

function setHover(year) {
  if (year === hoverYear) return;
  hoverYear = year;
  markRows('row-hover', year);
  showReadout(year ?? pinnedYear);
}

function showReadout(year) {
  const box = $('yearReadout');
  const r = lastResult;
  if (!r || !year || year > r.summary.years) {
    box.textContent = 'Point at any chart to trace a year across charts and tables. Click to pin it and see where every dollar went.';
    return;
  }
  const i = year - 1, d = deflate(year);
  const buy = r.charts.net_worth_buy[i] * d, rent = r.charts.net_worth_rent[i] * d;
  const gap = buy - rent;
  const parts = [
    ['Buy', fmtK(buy)], ['Rent', fmtK(rent)],
    [gap >= 0 ? 'Buying ahead by' : 'Renting ahead by', fmtK(Math.abs(gap))],
    ['Owning', fmt(r.charts.monthly_cost_buy[i] * d) + '/mo'], ['Renting', fmt(r.charts.monthly_cost_rent[i] * d) + '/mo'],
  ];
  box.replaceChildren(
    Object.assign(document.createElement('strong'), { textContent: `Year ${year} (${r.summary.start_year + i})${view.real ? ', today’s dollars' : ''}` }),
    ...parts.map(([k, v]) => {
      const s = document.createElement('span');
      s.append(k + ' ', Object.assign(document.createElement('b'), { textContent: v }));
      return s;
    }),
    Object.assign(document.createElement('span'), { className: 'readout-hint', textContent: pinnedYear === year ? 'Pinned' : 'Click to pin' }),
  );
}

function pinYear(year) {
  pinnedYear = year;
  markRows('row-pin', year);
  const panel = $('yearPanel');
  if (!year || !lastResult || year > lastResult.summary.years) { panel.classList.add('hidden'); pinnedYear = null; showReadout(hoverYear); return; }
  const r = lastResult, i = year - 1, b = r.annual_buyer[i], rn = r.annual_renter[i];
  const sell = r.charts.home_value[i] * r.summary.selling_costs_pct / 100;
  $('yearPanelTitle').textContent = `Year ${year} (${r.summary.start_year + i}): where every dollar went`;
  const table = (title, rows, perMonth = true) => {
    const t = document.createElement('table');
    t.className = 'breakdown';
    t.createCaption().textContent = title;
    const head = t.createTHead().insertRow();
    for (const h of perMonth ? ['', 'Year', 'Per month'] : ['', 'Amount']) head.append(Object.assign(document.createElement('th'), { textContent: h, scope: 'col' }));
    const body = t.createTBody();
    for (const [label, v, total] of rows) {
      if (v === 0 && !total) continue;
      const tr = body.insertRow();
      if (total) tr.className = 'total';
      tr.append(Object.assign(document.createElement('th'), { scope: 'row', textContent: label }));
      tr.insertCell().textContent = fmt(v);
      if (perMonth) tr.insertCell().textContent = fmt(v / 12);
    }
    return t;
  };
  const diff = b.total - rn.total;
  $('yearPanelBody').replaceChildren(
    table('Owning', [
      ['Interest', b.interest], ['Principal (builds equity)', b.principal], ['Property tax', b.property_tax],
      ['Insurance', b.insurance], ['HOA', b.hoa], ['Extra utilities', b.utilities], ['Maintenance', b.maintenance],
      ['PMI', b.pmi], ['Federal tax saved', -b.tax_benefit], ['Total', b.total, true],
    ]),
    table('Renting', [['Rent', rn.rent], ['Renters insurance', rn.insurance], ['Total', rn.total, true]]),
    table('Net worth at year end', [
      ['Home value', r.charts.home_value[i]], ['Loan balance', -r.charts.mortgage_balance[i]],
      [`Selling costs (${r.summary.selling_costs_pct}%)`, -sell],
      ['Buyer’s investments', r.charts.buyer_portfolio[i]],
      ['Buyer net worth', r.charts.net_worth_buy[i], true],
      ['Renter: down payment + closing costs invested', r.summary.down_payment_amt + r.summary.closing_costs_amt],
      ['Renter: monthly savings invested', r.charts.renter_added[i]],
      ['Renter: investment growth', r.charts.net_worth_rent[i] - r.summary.down_payment_amt - r.summary.closing_costs_amt - r.charts.renter_added[i]],
      ['Renter net worth', r.charts.net_worth_rent[i], true],
    ], false),
  );
  $('yearPanelNote').textContent = `${diff > 0 ? `Owning cost ${fmt(diff)} more than renting this year, so the renter invested that difference.` : `Owning cost ${fmt(-diff)} less than renting this year, so the buyer invested that difference.`} Amounts are in the dollars of each year.`;
  panel.classList.remove('hidden');
  showReadout(year);
}
$('btnCloseYear').addEventListener('click', () => pinYear(null));

// ── Tables ────────────────────────────────────────────────────────
function buildTable(id, rows, cols) {
  const tbl = $(id);
  tbl.replaceChildren();
  const head = tbl.createTHead().insertRow();
  for (const [label] of cols) head.appendChild(Object.assign(document.createElement('th'), { textContent: label, scope: 'col' }));
  const body = tbl.createTBody();
  for (const row of rows) {
    const tr = body.insertRow();
    if (row.year != null) tr.dataset.year = row.year;
    for (const [, key, kind] of cols) {
      const v = row[key];
      tr.insertCell().textContent = kind === 'money' ? fmt(v) : kind === 'pct' ? Math.round(v * 100) + '%' : v;
    }
  }
}

// ── Results ───────────────────────────────────────────────────────
function renderResults(r) {
  const s = r.summary;
  const banner = $('advantageBanner');
  const who = s.advantage === 'buying' ? 'Buying' : 'Renting and investing the difference';
  banner.className = 'verdict ' + (s.advantage === 'buying' ? 'buy' : 'rent');
  banner.replaceChildren(
    Object.assign(document.createElement('strong'), { textContent: who }),
    document.createTextNode(` leaves you ${fmtK(Math.abs(s.difference))} better off after ${s.years} year${s.years === 1 ? '' : 's'}.`),
  );
  document.title = `${s.advantage === 'buying' ? 'Buying' : 'Renting'} wins by ${fmtK(Math.abs(s.difference))} — HomeDecide`;

  $('mMonthlyPI').textContent = fmt(s.mortgage_payment);
  $('lblBuyNW').textContent = `Buy net worth (year ${s.years})`;
  $('mBuyNW').textContent = fmtK(s.final_buy_networth);
  $('lblRentNW').textContent = `Rent net worth (year ${s.years})`;
  $('mRentNW').textContent = fmtK(s.final_rent_networth);
  $('mBreakeven').textContent = s.breakeven_year == null ? 'Not reached' : `Year ${s.breakeven_year}`;

  $('mTotalInterest').textContent = fmtK(s.total_interest);
  $('mFinalHome').textContent = fmtK(s.final_home_value);
  $('mTaxSavings').textContent = fmtK(s.total_tax_savings);
  $('mPMI').textContent = fmtK(s.total_pmi);

  // Loan tab
  const term = Number(lastValues.loan_years);
  $('mLoan').textContent = fmtK(s.loan_amount);
  $('mUpfront').textContent = fmtK(s.down_payment_amt + s.closing_costs_amt);
  $('lblLoanInterest').textContent = `Interest paid (${Math.min(term, s.years)} yrs)`;
  $('mLoanInterest').textContent = fmtK(s.total_interest);
  $('mPayoff').textContent = s.loan_amount === 0 ? 'No loan' : term <= s.years ? `Year ${term}` : `After year ${s.years}`;

  // Taxes tab
  const t1 = r.annual_tax[0];
  $('taxNote').textContent = t1.itemizes
    ? `Year 1 (${t1.calendar_year}): itemizing beats the ${fmt(t1.standard)} standard deduction, saving ${fmt(t1.saving)} in federal tax (${Math.round(t1.marginal_rate * 100)}% bracket, SALT cap ${fmt(t1.salt_cap)}).`
    : `Year 1 (${t1.calendar_year}): the ${fmt(t1.standard)} standard deduction is larger than your itemized deductions, so owning saves no federal tax.`;
  buildTable('taxTable', r.annual_tax, [
    ['Year', 'calendar_year'], ['Itemized', 'owner_itemized', 'money'], ['Standard', 'standard', 'money'],
    ['SALT cap', 'salt_cap', 'money'], ['Interest deducted', 'deductible_interest', 'money'],
    ['Bracket', 'marginal_rate', 'pct'], ['Tax saved', 'saving', 'money'],
  ]);

  buildTable('buyerTable', r.annual_buyer, [
    ['Year', 'year'], ['P&I', 'pi', 'money'], ['Prop tax', 'property_tax', 'money'],
    ['Insurance', 'insurance', 'money'], ['HOA', 'hoa', 'money'], ['Maint.', 'maintenance', 'money'],
    ['PMI', 'pmi', 'money'], ['Tax saved (−)', 'tax_benefit', 'money'], ['Total', 'total', 'money'],
  ]);
  buildTable('renterTable', r.annual_renter, [
    ['Year', 'year'], ['Rent', 'rent', 'money'], ['Insurance', 'insurance', 'money'], ['Total', 'total', 'money'],
  ]);

  renderTakeaways(r);
  renderChips(lastValues);
  initLoan(lastValues, s);
  setupFilters(s.years);
  rendered = new Set();   // charts update in place
  selectTab(activeTab);
  pinYear(pinnedYear && pinnedYear <= s.years ? pinnedYear : null);
  markRows('row-hover', null);
}

function renderTakeaways(r) {
  const s = r.summary, b1 = r.annual_buyer[0], r1 = r.annual_renter[0];
  const items = [
    `In year 1, owning costs ${fmt(b1.total / 12)} a month after tax savings, against ${fmt(r1.total / 12)} for renting.`,
    s.breakeven_year == null
      ? `Buying does not catch up with renting within ${s.years} years.`
      : `Buying pulls ahead in year ${s.breakeven_year} and stays ahead.`,
  ];
  const itemizeYears = r.annual_tax.filter(t => t.saving > 0).length;
  items.push(itemizeYears
    ? `Owning lowers your federal tax in ${itemizeYears} of ${s.years} years, by ${fmt(s.avg_annual_tax_benefit)} a year on average.`
    : 'Owning does not lower your federal tax: the standard deduction is larger every year.');
  if (s.total_pmi > 0) {
    const last = r.charts.pmi_payments.findLastIndex(v => v > 0) + 1;
    items.push(`PMI costs ${fmt(s.total_pmi)} in total and ends in year ${last}.`);
  }
  $('takeaways').replaceChildren(...items.map(t => Object.assign(document.createElement('li'), { textContent: t })));
}

// ── Exports ───────────────────────────────────────────────────────
function download(name, type, text) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  URL.revokeObjectURL(url);
}

$('btnExportCSV').addEventListener('click', () => {
  const r = lastResult; if (!r) return;
  const cols = ['Year', 'CalendarYear', 'Interest', 'Principal', 'PropertyTax', 'Insurance', 'HOA', 'Utilities', 'Maintenance', 'PMI',
    'TaxSaved', 'OwningTotal', 'Rent', 'RentersInsurance', 'RentingTotal', 'Itemizes', 'HomeValue', 'LoanBalance', 'Equity',
    'BuyerInvestments', 'BuyNetWorth', 'RentNetWorth'];
  const rows = r.annual_buyer.map((b, i) => {
    const rn = r.annual_renter[i], t = r.annual_tax[i], c = r.charts;
    return [b.year, t.calendar_year, b.interest, b.principal, b.property_tax, b.insurance, b.hoa, b.utilities, b.maintenance, b.pmi,
      b.tax_benefit, b.total, rn.rent, rn.insurance, rn.total, t.itemizes ? 'yes' : 'no', Math.round(c.home_value[i]),
      Math.round(c.mortgage_balance[i]), Math.round(c.equity[i]), Math.round(c.buyer_portfolio[i]),
      Math.round(c.net_worth_buy[i]), Math.round(c.net_worth_rent[i])].join(',');
  });
  download('homedecide-analysis.csv', 'text/csv', [cols.join(','), ...rows].join('\n'));
});

$('btnCopyLink').addEventListener('click', e => copy(location.href, e.currentTarget));

$('btnExportPDF').addEventListener('click', () => {
  if (!lastResult) return;
  printReport({ r: lastResult, values: lastValues, valueText, fmt, fmtK, palette,
    takeaways: [...$('takeaways').children].map(li => li.textContent) });
});

$('btnExportTXT').addEventListener('click', () => {
  const r = lastResult; if (!r) return;
  const s = r.summary;
  const lines = [
    'HOMEDECIDE: BUY VS RENT ANALYSIS', '='.repeat(50), `Generated: ${new Date().toLocaleString()}`,
    `Link: ${location.href}`, '',
    'INPUTS', '-'.repeat(30), ...chipKeys(lastValues).map(k => '  ' + chipText(k, lastValues[k])), '',
    'RESULTS', '-'.repeat(30),
    `Monthly P&I:            ${fmt(s.mortgage_payment)}`,
    `Buy net worth (yr ${s.years}):  ${fmtK(s.final_buy_networth)}`,
    `Rent net worth (yr ${s.years}): ${fmtK(s.final_rent_networth)}`,
    `Advantage:              ${s.advantage.toUpperCase()} by ${fmtK(Math.abs(s.difference))}`,
    `Break-even:             ${s.breakeven_year == null ? 'not reached' : 'year ' + s.breakeven_year}`,
    `Total interest:         ${fmtK(s.total_interest)}`,
    `Final home value:       ${fmtK(s.final_home_value)}`,
    `Total PMI:              ${fmtK(s.total_pmi)}`,
    `Total tax savings:      ${fmtK(s.total_tax_savings)}`,
  ];
  download('homedecide-report.txt', 'text/plain', lines.join('\n'));
});

// ── Start ─────────────────────────────────────────────────────────
setupLoan({ fmt, fmtK, download });
setupScenarios({
  fmt, fmtK, chipText, valueText, current: () => lastValues,
  open: values => { setForm(withDefaults(values)); if (run(values, 'push')) { selectTab('overview'); window.scrollTo({ top: 0 }); } },
});
refreshLabels();
loadFromUrl();
