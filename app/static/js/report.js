// Printable report (save as PDF from the browser's print dialog).
import { INPUTS } from './engine.js';
import { FORM_FIELDS } from './state.js';
import { yearOption } from './charts.js';

const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

/** Render a chart off screen in the light theme and return it as an image. */
function chartImage(option) {
  const box = el('div');
  Object.assign(box.style, { position: 'fixed', left: '-10000px', top: '0', width: '900px', height: '360px' });
  document.body.append(box);
  const c = window.echarts.init(box, null, { renderer: 'canvas' });
  c.setOption({ ...option, animation: false, toolbox: { show: false } });
  const url = c.getDataURL({ type: 'png', pixelRatio: 2, backgroundColor: '#ffffff' });
  c.dispose(); box.remove();
  return el('img', { src: url, alt: option.title?.text || 'Chart', className: 'report-chart' });
}

function table(head, rows) {
  const t = el('table', { className: 'report-table' });
  const tr = t.createTHead().insertRow();
  for (const x of head) tr.append(el('th', { textContent: x }));
  const body = t.createTBody();
  for (const r of rows) { const row = body.insertRow(); r.forEach(v => { row.insertCell().textContent = v; }); }
  return t;
}

/** Build the report and open the print dialog. h: { r, values, valueText, fmt, fmtK, takeaways, palette } */
export function printReport(h) {
  const { r, values, fmt, fmtK } = h;
  const s = r.summary;
  const root = $('report');
  const html = document.documentElement;
  const theme = html.getAttribute('data-theme');
  html.setAttribute('data-theme', 'light');       // charts and colours for paper
  const c = h.palette();
  const pts = a => a.map((v, i) => [i + 1, v]);
  const base = { startYear: s.start_year, xMax: s.years + 0.5, zoom: false, fmt, money: fmtK };

  const charts = [
    yearOption({ ...base, title: 'Net worth over time', series: [
      { name: 'Buy', data: pts(r.charts.net_worth_buy), color: c.series[0] },
      { name: 'Rent and invest', data: pts(r.charts.net_worth_rent), color: c.series[1], dash: true }],
      markLines: s.breakeven_month ? [{ x: s.breakeven_month / 12, label: `Break-even: year ${s.breakeven_year}` }] : [] }),
    yearOption({ ...base, title: 'Monthly cost after tax savings (yearly average)', series: [
      { name: 'Owning', data: pts(r.charts.monthly_cost_buy), color: c.series[0] },
      { name: 'Renting', data: pts(r.charts.monthly_cost_rent), color: c.series[1], dash: true }] }),
    yearOption({ ...base, title: 'Each year’s loan payments: interest and principal', series: [
      { name: 'Interest', kind: 'bar', stack: 'p', data: pts(r.annual_buyer.map(b => b.interest)), color: c.series[1] },
      { name: 'Principal', kind: 'bar', stack: 'p', data: pts(r.annual_buyer.map(b => b.principal)), color: c.series[0] }] }),
  ].map(chartImage);
  html.setAttribute('data-theme', theme);

  const label = k => INPUTS[k].label;
  root.replaceChildren(
    el('h1', { textContent: 'HomeDecide: buy vs rent report' }),
    el('p', { className: 'report-meta', textContent: `Created ${new Date().toLocaleString()} · ${location.href}` }),
    el('p', { className: 'report-verdict', textContent:
      `${s.advantage === 'buying' ? 'Buying' : 'Renting and investing the difference'} leaves you ${fmtK(Math.abs(s.difference))} better off after ${s.years} years. ` +
      (s.breakeven_year == null ? 'Buying does not catch up within that time.' : `Buying pulls ahead in year ${s.breakeven_year}.`) }),
    el('h2', { textContent: 'Key numbers' }),
    table(['', ''], [
      ['Monthly payment (principal and interest)', fmt(s.mortgage_payment)],
      [`Buyer net worth, year ${s.years}`, fmt(s.final_buy_networth)],
      [`Renter net worth, year ${s.years}`, fmt(s.final_rent_networth)],
      ['Loan amount', fmt(s.loan_amount)], ['Down payment + closing costs', fmt(s.down_payment_amt + s.closing_costs_amt)],
      ['Total interest', fmt(s.total_interest)], ['Total PMI', fmt(s.total_pmi)],
      ['Federal tax saved by owning', fmt(s.total_tax_savings)], ['Final home value', fmt(s.final_home_value)],
    ]),
    el('h2', { textContent: 'Takeaways' }),
    el('ul', {}, ...h.takeaways.map(t => el('li', { textContent: t }))),
    el('h2', { textContent: 'Inputs' }),
    table(['Input', 'Value'], FORM_FIELDS.map(k => [label(k), h.valueText(k, values[k])])),
    el('h2', { textContent: 'Charts' }),
    ...charts,
    el('h2', { className: 'page-break', textContent: 'Year by year' }),
    table(['Year', 'Owning', 'Renting', 'Tax saved', 'Interest', 'Principal', 'Home value', 'Loan balance', 'Buyer net worth', 'Renter net worth'],
      r.annual_buyer.map((b, i) => [
        `${b.year} (${s.start_year + i})`, fmt(b.total), fmt(r.annual_renter[i].total), fmt(b.tax_benefit), fmt(b.interest), fmt(b.principal),
        fmt(r.charts.home_value[i]), fmt(r.charts.mortgage_balance[i]), fmt(r.charts.net_worth_buy[i]), fmt(r.charts.net_worth_rent[i]),
      ])),
    el('p', { className: 'report-meta', textContent: 'Federal tax uses 2026 rules. Estimates only, not financial advice.' }),
  );
  const done = () => { root.replaceChildren(); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  window.print();
}
