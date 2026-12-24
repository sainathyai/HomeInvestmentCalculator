import { analyze } from './engine.js';

// ── Theme ─────────────────────────────────────────────────────────
const html = document.documentElement;
const savedTheme = localStorage.getItem('hd-theme') ||
  (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
html.setAttribute('data-theme', savedTheme);

document.getElementById('themeToggle').addEventListener('click', () => {
  const next = html.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
  html.setAttribute('data-theme', next);
  localStorage.setItem('hd-theme', next);
  if (lastResult) renderCharts(lastResult); // re-render with new colors
});

// ── Slider labels ─────────────────────────────────────────────────
const sliderMap = {
  down_payment_pct:    ['lbl_down',  v => v + '%'],
  mortgage_rate:       ['lbl_rate',  v => parseFloat(v).toFixed(1) + '%'],
  pmi_rate:            ['lbl_pmi',   v => parseFloat(v).toFixed(1) + '%'],
  property_tax_rate:   ['lbl_ptax',  v => parseFloat(v).toFixed(1) + '%'],
  assessment_cap_pct:  ['lbl_acap',  v => Number(v) === 0 ? 'None' : v + '%/yr'],
  insurance_inflation: ['lbl_insg',  v => parseFloat(v).toFixed(1) + '%'],
  hoa_inflation:       ['lbl_hoag',  v => parseFloat(v).toFixed(1) + '%'],
  maintenance_pct:     ['lbl_maint', v => parseFloat(v).toFixed(1) + '%'],
  rent_inflation:      ['lbl_rinf',  v => parseFloat(v).toFixed(1) + '%'],
  home_appreciation:   ['lbl_appr',  v => parseFloat(v).toFixed(1) + '%'],
  invest_return:       ['lbl_inv',   v => parseFloat(v).toFixed(1) + '%'],
  closing_costs_pct:   ['lbl_close', v => parseFloat(v).toFixed(1) + '%'],
  selling_costs_pct:   ['lbl_sell',  v => parseFloat(v).toFixed(1) + '%'],
  years:               ['lbl_years', v => v + ' yrs'],
};

document.querySelectorAll('input[type="range"]').forEach(input => {
  const cfg = sliderMap[input.name];
  if (!cfg) return;
  const [id, fmt] = cfg;
  const label = document.getElementById(id);
  if (label) {
    input.addEventListener('input', () => { label.textContent = fmt(input.value); });
  }
});

// PMI field visibility
const downSlider = document.querySelector('[name="down_payment_pct"]');
const pmiFields  = ['pmiField', 'pmiRemovalField'].map(id => document.getElementById(id));
function togglePMI() {
  const show = parseFloat(downSlider.value) < 20;
  pmiFields.forEach(f => { f.style.display = show ? '' : 'none'; });
}
downSlider.addEventListener('input', togglePMI);
togglePMI();

// ── Helpers ───────────────────────────────────────────────────────
const fmt  = n => '$' + Math.round(n).toLocaleString();
const fmtK = n => {
  const abs = Math.abs(n);
  if (abs >= 1e6) return (n < 0 ? '-$' : '$') + (abs / 1e6).toFixed(1) + 'M';
  if (abs >= 1e3) return (n < 0 ? '-$' : '$') + (abs / 1e3).toFixed(0) + 'K';
  return fmt(n);
};

function getChartColors() {
  const dark = html.getAttribute('data-theme') === 'dark';
  return {
    grid:   dark ? 'rgba(255,255,255,.07)' : 'rgba(0,0,0,.06)',
    text:   dark ? '#9CA3AF' : '#6B7280',
    buy:    '#2E86AB',
    rent:   '#06A77D',
    danger: '#D62828',
    accent: '#4F46E5',
    orange: '#F77F00',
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
    ctx.setLineDash([]); ctx.fillStyle = opts.color; ctx.font = '600 11px Inter, sans-serif';
    const text = opts.label, w = ctx.measureText(text).width;
    ctx.fillText(text, px + 6 + w > area.right ? px - w - 6 : px + 6, area.top + 14);
    ctx.restore();
  },
};

// ── Chart instances ───────────────────────────────────────────────
let charts = {};
function destroyCharts() { Object.values(charts).forEach(c => c.destroy()); charts = {}; }

function makeChart(id, config) {
  const ctx = document.getElementById(id).getContext('2d');
  charts[id] = new Chart(ctx, config);
}

function lineOptions(title, yFmt) {
  const c = getChartColors();
  return {
    responsive: true,
    plugins: {
      legend: { labels: { color: c.text, font: { size: 11 } } },
      title:  { display: true, text: title, color: c.text, font: { size: 12, weight: '600' } },
      tooltip: { callbacks: { label: ctx => ' ' + fmtK(ctx.parsed.y) } },
    },
    scales: {
      x: { ticks: { color: c.text, font: { size: 10 } }, grid: { color: c.grid } },
      y: {
        ticks: { color: c.text, font: { size: 10 }, callback: yFmt || (v => fmtK(v)) },
        grid: { color: c.grid },
      },
    },
  };
}

function renderCharts(r) {
  destroyCharts();
  const c  = getChartColors();
  const yr = r.charts.year_labels;

  // Net Worth
  makeChart('chartNetWorth', {
    type: 'line',
    plugins: [breakevenLine],
    data: {
      labels: yr,
      datasets: [
        { label: 'Buy Net Worth', data: r.charts.net_worth_buy, borderColor: c.buy, backgroundColor: c.buy + '22', fill: true, tension: .3, pointRadius: 0, borderWidth: 2 },
        { label: 'Rent Net Worth', data: r.charts.net_worth_rent, borderColor: c.rent, backgroundColor: c.rent + '22', fill: true, tension: .3, pointRadius: 0, borderWidth: 2, borderDash: [5,3] },
      ],
    },
    options: {
      ...lineOptions('Net Worth Over Time'),
      plugins: {
        ...lineOptions('Net Worth Over Time').plugins,
        breakeven: r.summary.breakeven_month
          ? { month: r.summary.breakeven_month, color: c.danger, label: `Break-even: year ${r.summary.breakeven_year}` }
          : null,
      },
    },
  });

  // Home Value vs Mortgage
  makeChart('chartHomeVsMortgage', {
    type: 'line',
    data: {
      labels: yr,
      datasets: [
        { label: 'Home Value',      data: r.charts.home_value,       borderColor: c.rent, fill: false, tension: .3, pointRadius: 0, borderWidth: 2 },
        { label: 'Mortgage Balance',data: r.charts.mortgage_balance, borderColor: c.danger, fill: false, tension: .3, pointRadius: 0, borderWidth: 2 },
        { label: 'Equity',          data: r.charts.equity,           borderColor: c.buy, backgroundColor: c.buy + '18', fill: true, tension: .3, pointRadius: 0, borderWidth: 1.5 },
      ],
    },
    options: lineOptions('Home Value vs Mortgage Balance'),
  });

  // Monthly Costs
  makeChart('chartMonthlyCosts', {
    type: 'line',
    data: {
      labels: yr,
      datasets: [
        { label: 'Buyer Total Cost', data: r.charts.monthly_cost_buy,  borderColor: c.buy,  fill: false, tension: .3, pointRadius: 0, borderWidth: 2 },
        { label: 'Renter Total Cost',data: r.charts.monthly_cost_rent, borderColor: c.rent, fill: false, tension: .3, pointRadius: 0, borderWidth: 2, borderDash: [5,3] },
      ],
    },
    options: lineOptions('Average Monthly Cost (after tax savings)', v => '$' + Math.round(v).toLocaleString()),
  });

  // Cumulative P&I
  makeChart('chartCumulative', {
    type: 'line',
    data: {
      labels: yr,
      datasets: [
        { label: 'Cumulative Interest',  data: r.charts.cumulative_interest,  borderColor: c.danger, fill: false, tension: .3, pointRadius: 0, borderWidth: 2 },
        { label: 'Cumulative Principal', data: r.charts.cumulative_principal, borderColor: c.rent,   fill: false, tension: .3, pointRadius: 0, borderWidth: 2 },
      ],
    },
    options: lineOptions('Cumulative Principal & Interest Paid'),
  });

  // Tax & PMI
  makeChart('chartTaxPMI', {
    type: 'bar',
    data: {
      labels: yr,
      datasets: [
        { label: 'Annual Tax Savings', data: r.charts.tax_savings,   backgroundColor: c.rent + 'BB' },
        { label: 'Annual PMI Paid',    data: r.charts.pmi_payments,  backgroundColor: c.danger + 'BB' },
      ],
    },
    options: { ...lineOptions('Annual Tax Savings & PMI'), scales: { ...lineOptions('Annual Tax Savings & PMI').scales, x: { ...lineOptions('Annual Tax Savings & PMI').scales.x, stacked: false } } },
  });
}

// ── Tables ────────────────────────────────────────────────────────
function buildTable(tableId, rows, cols) {
  const tbl = document.getElementById(tableId);
  tbl.innerHTML = '';
  const head = tbl.insertRow();
  cols.forEach(([label]) => {
    const th = document.createElement('th');
    th.textContent = label;
    head.appendChild(th);
  });
  rows.forEach(row => {
    const tr = tbl.insertRow();
    cols.forEach(([, key, money]) => {
      const td = tr.insertCell();
      td.textContent = money ? fmt(row[key]) : row[key];
    });
  });
}

// ── Render Results ────────────────────────────────────────────────
let lastResult = null;

function renderResults(r) {
  lastResult = r;
  const s = r.summary;

  // Banner
  const banner = document.getElementById('advantageBanner');
  if (s.advantage === 'buying') {
    banner.className = 'summary-banner buy';
    banner.innerHTML = `🏠 <strong>Buying</strong> builds ${fmtK(Math.abs(s.difference))} more wealth over ${s.years} years`;
  } else {
    banner.className = 'summary-banner rent';
    banner.innerHTML = `💼 <strong>Renting & investing</strong> builds ${fmtK(Math.abs(s.difference))} more wealth over ${s.years} years`;
  }
  if (s.breakeven_year) {
    banner.innerHTML += ` &nbsp;·&nbsp; Breakeven at year ${s.breakeven_year}`;
  }

  // Metrics row 1
  document.getElementById('mMonthlyPI').textContent    = fmt(s.mortgage_payment);
  document.getElementById('lblBuyNW').textContent      = `Buy Net Worth (Yr ${s.years})`;
  document.getElementById('mBuyNW').textContent        = fmtK(s.final_buy_networth);
  document.getElementById('lblRentNW').textContent     = `Rent Net Worth (Yr ${s.years})`;
  document.getElementById('mRentNW').textContent       = fmtK(s.final_rent_networth);
  const adv = document.getElementById('mAdvantage');
  adv.textContent  = s.advantage === 'buying' ? '🏠 Buying' : '💼 Renting';
  adv.style.color  = s.advantage === 'buying' ? 'var(--buy-color)' : 'var(--rent-color)';

  // Metrics row 2
  document.getElementById('mTotalInterest').textContent = fmtK(s.total_interest);
  document.getElementById('mFinalHome').textContent     = fmtK(s.final_home_value);
  document.getElementById('mTaxSavings').textContent    = fmtK(s.total_tax_savings);
  document.getElementById('mPMI').textContent           = fmtK(s.total_pmi);

  // Tax note
  const t1 = r.annual_tax[0];
  document.getElementById('taxNote').textContent = t1.itemizes
    ? `Year 1 (${t1.calendar_year}): itemizing beats the $${t1.standard.toLocaleString()} standard deduction, saving ${fmt(t1.saving)} in federal tax `
      + `(${Math.round(t1.marginal_rate * 100)}% bracket, SALT cap $${t1.salt_cap.toLocaleString()}).`
    : `Year 1 (${t1.calendar_year}): the $${t1.standard.toLocaleString()} standard deduction is larger than your itemized deductions, so owning saves no federal tax.`;

  // Charts
  renderCharts(r);

  // Tables
  buildTable('buyerTable', r.annual_buyer, [
    ['Year','year',false],['P&I','pi',true],['Prop Tax','property_tax',true],
    ['Insurance','insurance',true],['HOA','hoa',true],['Maintenance','maintenance',true],
    ['PMI','pmi',true],['Tax Savings (−)','tax_benefit',true],['Total','total',true],
  ]);
  buildTable('renterTable', r.annual_renter, [
    ['Year','year',false],['Rent','rent',true],['Insurance','insurance',true],['Total','total',true],
  ]);

  // Show results
  document.getElementById('emptyState').classList.add('hidden');
  document.getElementById('resultsContent').classList.remove('hidden');

  // Store for CSV/TXT export
  window._hdResult = r;
}

// ── Form submit ───────────────────────────────────────────────────
const form = document.getElementById('calcForm');
const formError = document.getElementById('formError');

function showErrors(errors) {
  form.querySelectorAll('.field-error').forEach(el => el.remove());
  form.querySelectorAll('.field.has-error').forEach(el => el.classList.remove('has-error'));
  const names = Object.keys(errors);
  names.forEach(name => {
    const input = form.elements[name];
    const field = input && input.closest('.field');
    if (!field) return;
    field.classList.add('has-error');
    field.closest('.input-section')?.classList.add('open');
    const msg = Object.assign(document.createElement('p'), { className: 'field-error', textContent: errors[name] });
    field.appendChild(msg);
  });
  formError.textContent = names.length ? `Please fix ${names.length === 1 ? 'the highlighted field' : `${names.length} highlighted fields`}.` : '';
  formError.classList.toggle('hidden', !names.length);
  if (names.length) form.elements[names[0]]?.focus();
}

form.addEventListener('submit', e => {
  e.preventDefault();
  const outcome = analyze(Object.fromEntries(new FormData(form).entries()));
  showErrors(outcome.ok ? {} : outcome.errors);
  if (!outcome.ok) {
    document.getElementById('resultsContent').classList.add('hidden');
    document.getElementById('emptyState').classList.add('hidden');
    return;
  }
  renderResults(outcome.result);
});

// Auto-calculate on load
form.requestSubmit();

// ── Export CSV ────────────────────────────────────────────────────
document.getElementById('btnExportCSV').addEventListener('click', () => {
  const r = window._hdResult; if (!r) return;
  const rows = r.annual_buyer.map((b, i) => {
    const rn = r.annual_renter[i];
    return [b.year,b.pi,b.property_tax,b.insurance,b.hoa,b.maintenance,b.pmi,b.tax_benefit,b.total,
            rn.rent,rn.insurance,rn.total,
            r.charts.net_worth_buy[i],r.charts.net_worth_rent[i],
            r.charts.home_value[i],r.charts.mortgage_balance[i]].join(',');
  });
  const header = 'Year,P&I,PropertyTax,Insurance,HOA,Maintenance,PMI,TaxSavings(subtracted),BuyerTotal,Rent,RenterInsurance,RenterTotal,BuyNetWorth,RentNetWorth,HomeValue,MortgageBalance';
  const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv' });
  const url  = URL.createObjectURL(blob);
  const a    = Object.assign(document.createElement('a'), { href: url, download: 'homedecide-analysis.csv' });
  a.click(); URL.revokeObjectURL(url);
});

// ── Export TXT ────────────────────────────────────────────────────
document.getElementById('btnExportTXT').addEventListener('click', () => {
  const r = window._hdResult; if (!r) return;
  const s = r.summary;
  const lines = [
    'HOMEDECIDE — BUY VS RENT ANALYSIS REPORT',
    '='.repeat(50),
    `Generated: ${new Date().toLocaleString()}`,
    '',
    'RESULTS SUMMARY',
    '='.repeat(50),
    `Monthly P&I:           ${fmt(s.mortgage_payment)}`,
    `Buy Net Worth (Yr ${s.years}):  ${fmtK(s.final_buy_networth)}`,
    `Rent Net Worth (Yr ${s.years}): ${fmtK(s.final_rent_networth)}`,
    `Advantage:             ${s.advantage.toUpperCase()}  (${fmtK(Math.abs(s.difference))})`,
    `Breakeven:             ${s.breakeven_year ? 'Year ' + s.breakeven_year : 'No breakeven in timeframe'}`,
    '',
    'BUYER TOTALS',
    '-'.repeat(30),
    `Total Interest Paid:   ${fmtK(s.total_interest)}`,
    `Final Home Value:      ${fmtK(s.final_home_value)}`,
    `Total PMI Paid:        ${fmtK(s.total_pmi)}`,
    `Total Tax Savings:     ${fmtK(s.total_tax_savings)}`,
    `Avg Annual Tax Benefit:${fmtK(s.avg_annual_tax_benefit)}`,
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/plain' });
  const url  = URL.createObjectURL(blob);
  const a    = Object.assign(document.createElement('a'), { href: url, download: 'homedecide-report.txt' });
  a.click(); URL.revokeObjectURL(url);
});

// ── Collapsible sections ──────────────────────────────────────────
document.querySelectorAll('.section-toggle').forEach(toggle => {
  toggle.addEventListener('click', () => {
    toggle.closest('.input-section').classList.toggle('open');
  });
});
