import { analyze } from './engine.js';
import { FORM_FIELDS, toQuery, fromQuery, withDefaults, changedFields, nonDefaultFields } from './state.js';

const $ = id => document.getElementById(id);
const html = document.documentElement;

// ── Theme ─────────────────────────────────────────────────────────
html.setAttribute('data-theme', localStorage.getItem('hd-theme') ||
  (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
$('themeToggle').addEventListener('click', () => {
  const next = html.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
  html.setAttribute('data-theme', next);
  localStorage.setItem('hd-theme', next);
  if (lastResult) { resetCharts(); renderTab(activeTab); }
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

function showErrors(errors) {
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
  if (names.length) form.elements[names[0]]?.focus();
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
function run(raw, mode) {
  const outcome = analyze(raw);
  showErrors(outcome.ok ? {} : outcome.errors);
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

form.addEventListener('input', () => { refreshLabels(); trackChanges(); });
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
const TABS = ['overview', 'networth', 'costs', 'loan', 'taxes', 'years'];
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
function colors() {
  const dark = html.getAttribute('data-theme') === 'dark';
  return {
    surface: dark ? '#0d1120' : '#ffffff',
    grid: dark ? 'rgba(255,255,255,.07)' : 'rgba(0,0,0,.06)',
    text: dark ? '#9aadc8' : '#6B7280',
    ink: dark ? '#eef2f9' : '#111827',
    buy: '#2E86AB', rent: '#06A77D', danger: '#D62828',
    // Categorical slots 1-7 in fixed order (validated reference palette), light or dark steps
    series: dark
      ? ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef']
      : ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2'],
  };
}

let charts = {};
let rendered = new Set();
function resetCharts() { Object.values(charts).forEach(c => c.destroy()); charts = {}; rendered = new Set(); }
function makeChart(id, config) { charts[id] = new Chart($(id), config); }

function baseOptions(title, { money = fmtK, stacked = false } = {}) {
  const c = colors();
  return {
    responsive: true,
    aspectRatio: window.innerWidth < 640 ? 1.3 : 2.6,
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: { labels: { color: c.text, font: { size: 11 }, boxWidth: 12 } },
      title: { display: true, text: title, color: c.ink, font: { size: 13, weight: '600' }, align: 'start' },
      tooltip: { callbacks: { title: items => `Year ${items[0].label}`, label: ctx => ` ${ctx.dataset.label}: ${fmt(ctx.parsed.y)}` } },
    },
    scales: {
      x: { stacked, ticks: { color: c.text, font: { size: 10 } }, grid: { display: false }, title: { display: true, text: 'Year', color: c.text, font: { size: 10 } } },
      y: { stacked, ticks: { color: c.text, font: { size: 10 }, callback: v => money(v) }, grid: { color: c.grid } },
    },
  };
}

// Dashed vertical line at the break-even month. Year k's point sits at index k-1.
const breakevenLine = {
  id: 'breakeven',
  afterDatasetsDraw(chart, _args, opts) {
    if (!opts || !opts.month) return;
    const { ctx, chartArea: area, scales: { x } } = chart;
    const px = x.getPixelForValue(Math.max(0, opts.month / 12 - 1));
    if (!(px >= area.left && px <= area.right)) return;
    ctx.save();
    ctx.strokeStyle = opts.color; ctx.lineWidth = 1; ctx.setLineDash([4, 3]);
    ctx.beginPath(); ctx.moveTo(px, area.top); ctx.lineTo(px, area.bottom); ctx.stroke();
    ctx.setLineDash([]); ctx.fillStyle = opts.text; ctx.font = '600 11px Inter, sans-serif';
    const w = ctx.measureText(opts.label).width;
    ctx.fillText(opts.label, px + 6 + w > area.right ? px - w - 6 : px + 6, area.top + 14);
    ctx.restore();
  },
};

const line = (label, data, color, extra = {}) =>
  ({ label, data, borderColor: color, backgroundColor: color, pointRadius: 0, pointHoverRadius: 4, borderWidth: 2, tension: 0.25, ...extra });

function netWorthChart(id, r) {
  const c = colors(), o = baseOptions('Net worth over time');
  o.plugins.breakeven = r.summary.breakeven_month
    ? { month: r.summary.breakeven_month, color: c.danger, text: c.ink, label: `Break-even: year ${r.summary.breakeven_year}` }
    : null;
  makeChart(id, {
    type: 'line', plugins: [breakevenLine],
    data: { labels: r.charts.year_labels, datasets: [
      line('Buy', r.charts.net_worth_buy, c.buy),
      line('Rent and invest', r.charts.net_worth_rent, c.rent, { borderDash: [6, 3] }),
    ] },
    options: o,
  });
}

const yearly = cum => cum.map((v, i) => v - (i ? cum[i - 1] : 0));
const bar = (label, data, color, c, stack) =>
  ({ label, data, backgroundColor: color, borderColor: c.surface, borderWidth: 1, borderRadius: 2, stack });

const TAB_RENDER = {
  overview(r) { netWorthChart('chartOverview', r); },
  networth(r) {
    const c = colors();
    netWorthChart('chartNetWorth', r);
    makeChart('chartHomeVsMortgage', {
      type: 'line',
      data: { labels: r.charts.year_labels, datasets: [
        line('Home value', r.charts.home_value, c.rent),
        line('Loan balance', r.charts.mortgage_balance, c.danger),
        line('Equity', r.charts.equity, c.buy, { fill: true, backgroundColor: c.buy + '22' }),
      ] },
      options: baseOptions('Home value, loan balance and equity'),
    });
  },
  costs(r) {
    const c = colors();
    makeChart('chartMonthlyCosts', {
      type: 'line',
      data: { labels: r.charts.year_labels, datasets: [
        line('Owning', r.charts.monthly_cost_buy, c.buy),
        line('Renting', r.charts.monthly_cost_rent, c.rent, { borderDash: [6, 3] }),
      ] },
      options: baseOptions('Average monthly cost, after tax savings', { money: fmt }),
    });
    const parts = [
      ['Principal and interest', b => b.pi], ['Property tax', b => b.property_tax],
      ['Insurance', b => b.insurance], ['HOA and utilities', b => b.hoa + b.utilities],
      ['Maintenance', b => b.maintenance], ['PMI', b => b.pmi], ['Tax savings', b => -b.tax_benefit],
    ];
    const datasets = parts
      .map(([label, f], i) => ({ type: 'bar', ...bar(label, r.annual_buyer.map(b => Math.round(f(b) / 12)), c.series[i], c, 'own') }))
      .filter(d => d.data.some(v => v !== 0));
    datasets.push({ type: 'line', label: 'Rent', data: r.charts.monthly_cost_rent.map(Math.round), borderColor: c.ink,
      backgroundColor: c.ink, borderDash: [4, 3], borderWidth: 2, pointRadius: 0, stack: 'rent' });
    makeChart('chartCostBreakdown', {
      type: 'bar', data: { labels: r.charts.year_labels, datasets },
      options: baseOptions('Where each month of owning goes (yearly average)', { money: fmt, stacked: true }),
    });
  },
  loan(r) {
    const c = colors();
    makeChart('chartInterestPrincipal', {
      type: 'bar',
      data: { labels: r.charts.year_labels, datasets: [
        bar('Interest', yearly(r.charts.cumulative_interest), c.series[1], c, 'p'),
        bar('Principal', yearly(r.charts.cumulative_principal), c.series[0], c, 'p'),
      ] },
      options: baseOptions('Each year’s payments: interest and principal', { stacked: true }),
    });
    makeChart('chartCumulative', {
      type: 'line',
      data: { labels: r.charts.year_labels, datasets: [
        line('Interest paid so far', r.charts.cumulative_interest, c.series[1]),
        line('Principal paid so far', r.charts.cumulative_principal, c.series[0]),
      ] },
      options: baseOptions('Cumulative interest and principal'),
    });
  },
  taxes(r) {
    const c = colors();
    const datasets = [bar('Federal tax saved', r.charts.tax_savings, c.series[2], c)];
    if (r.charts.pmi_payments.some(v => v > 0)) datasets.push(bar('PMI paid', r.charts.pmi_payments, c.series[1], c));
    makeChart('chartTaxPMI', { type: 'bar', data: { labels: r.charts.year_labels, datasets }, options: baseOptions('Tax savings and PMI by year') });
  },
  years() {},
};

function renderTab(name) {
  if (!lastResult || rendered.has(name)) return;
  rendered.add(name);
  TAB_RENDER[name](lastResult);
}

// ── Tables ────────────────────────────────────────────────────────
function buildTable(id, rows, cols) {
  const tbl = $(id);
  tbl.replaceChildren();
  const head = tbl.createTHead().insertRow();
  for (const [label] of cols) head.appendChild(Object.assign(document.createElement('th'), { textContent: label, scope: 'col' }));
  const body = tbl.createTBody();
  for (const row of rows) {
    const tr = body.insertRow();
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
  resetCharts();
  selectTab(activeTab);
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
  const header = 'Year,P&I,PropertyTax,Insurance,HOA,Maintenance,PMI,TaxSavings(subtracted),BuyerTotal,Rent,RenterInsurance,RenterTotal,BuyNetWorth,RentNetWorth,HomeValue,LoanBalance';
  const rows = r.annual_buyer.map((b, i) => {
    const rn = r.annual_renter[i];
    return [b.year, b.pi, b.property_tax, b.insurance, b.hoa, b.maintenance, b.pmi, b.tax_benefit, b.total,
      rn.rent, rn.insurance, rn.total, r.charts.net_worth_buy[i], r.charts.net_worth_rent[i],
      r.charts.home_value[i], r.charts.mortgage_balance[i]].join(',');
  });
  download('homedecide-analysis.csv', 'text/csv', [header, ...rows].join('\n'));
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
refreshLabels();
loadFromUrl();
