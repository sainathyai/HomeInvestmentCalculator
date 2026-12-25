// Scenarios tab: save the current analysis, open or share saved ones, compare two.
import { analyze } from './engine.js';
import { load, store, addScenario, removeScenario, inputDiff } from './scenarios.js';
import { toQuery } from './state.js';
import { draw, palette, yearOption } from './charts.js';

const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

let h = null;      // { fmt, fmtK, chipText, valueText, current: () => values, open: values => void }
let list = [];

const linkFor = values => `${location.origin}${location.pathname}?${toQuery(values)}`;
const resultOf = values => { const o = analyze(values); return o.ok ? o.result : null; };
const verdict = s => `${s.advantage === 'buying' ? 'Buying' : 'Renting'} ahead by ${h.fmtK(Math.abs(s.difference))}`;
const brief = v => ['home_price', 'down_payment_pct', 'mortgage_rate', 'loan_years', 'monthly_rent', 'years'].map(k => h.chipText(k, v[k])).join(' · ');

function persist() {
  try { store(localStorage, list); return true; } catch { return false; }
}

async function copy(text, btn) {
  const label = btn.textContent;
  try { await navigator.clipboard.writeText(text); btn.textContent = 'Copied'; }
  catch { window.prompt('Copy this link:', text); }
  setTimeout(() => { btn.textContent = label; }, 1500);
}

function renderList() {
  const ul = $('scenarioList');
  $('scenarioEmpty').classList.toggle('hidden', list.length > 0);
  ul.replaceChildren(...list.map(s => {
    const r = resultOf(s.values);
    const open = el('button', { type: 'button', className: 'btn-secondary btn-sm', textContent: 'Open' });
    open.addEventListener('click', () => h.open(s.values));
    const link = el('button', { type: 'button', className: 'btn-ghost btn-sm', textContent: 'Copy link' });
    link.addEventListener('click', () => copy(linkFor(s.values), link));
    const del = el('button', { type: 'button', className: 'btn-ghost btn-sm btn-danger', textContent: 'Delete' });
    del.addEventListener('click', () => {
      if (!window.confirm(`Delete the scenario "${s.name}"?`)) return;
      list = removeScenario(list, s.id); persist(); renderScenarios();
    });
    return el('li', { className: 'scenario' },
      el('div', { className: 'scenario-main' },
        el('strong', { textContent: s.name }),
        el('span', { className: 'scenario-verdict', textContent: r ? verdict(r.summary) : 'Inputs no longer valid' }),
        el('span', { className: 'scenario-brief', textContent: brief(s.values) }),
        el('span', { className: 'scenario-date', textContent: `Saved ${new Date(s.savedAt).toLocaleDateString()}` })),
      el('div', { className: 'scenario-actions' }, open, link, del));
  }));
}

function fillSelect(sel, keep) {
  const opts = [['current', 'Current analysis'], ...list.map(s => [s.id, s.name])];
  sel.replaceChildren(...opts.map(([v, t]) => el('option', { value: v, textContent: t })));
  sel.value = opts.some(([v]) => v === keep) ? keep : opts[0][0];
}

const valuesFor = key => (key === 'current' ? h.current() : list.find(s => s.id === key)?.values);
const nameFor = key => (key === 'current' ? 'Current analysis' : list.find(s => s.id === key)?.name);

function renderCompare() {
  const a = $('cmpA'), b = $('cmpB');
  fillSelect(a, a.value || 'current');
  fillSelect(b, b.value || list[0]?.id || 'current');
  const box = $('cmpBody');
  if (!list.length) { box.classList.add('hidden'); $('cmpEmpty').classList.remove('hidden'); return; }
  box.classList.remove('hidden'); $('cmpEmpty').classList.add('hidden');

  const va = valuesFor(a.value), vb = valuesFor(b.value);
  const ra = resultOf(va), rb = resultOf(vb);
  if (!ra || !rb) { $('cmpTable').replaceChildren(); return; }
  const sa = ra.summary, sb = rb.summary;
  const money = n => h.fmt(n);
  const delta = (x, y, f = money) => (y - x === 0 ? 'Same' : `${y - x > 0 ? '+' : '−'}${f(Math.abs(y - x))}`);
  const be = s => (s.breakeven_year == null ? 'Not reached' : `Year ${s.breakeven_year}`);
  const rows = [
    ['Result', verdict(sa), verdict(sb), ''],
    [`Buyer net worth (end)`, h.fmtK(sa.final_buy_networth), h.fmtK(sb.final_buy_networth), delta(sa.final_buy_networth, sb.final_buy_networth, h.fmtK)],
    [`Renter net worth (end)`, h.fmtK(sa.final_rent_networth), h.fmtK(sb.final_rent_networth), delta(sa.final_rent_networth, sb.final_rent_networth, h.fmtK)],
    ['Buying minus renting', h.fmtK(sa.difference), h.fmtK(sb.difference), delta(sa.difference, sb.difference, h.fmtK)],
    ['Break-even', be(sa), be(sb), ''],
    ['Monthly payment (P&I)', money(sa.mortgage_payment), money(sb.mortgage_payment), delta(sa.mortgage_payment, sb.mortgage_payment)],
    ['Owning, year 1 per month', money(ra.annual_buyer[0].total / 12), money(rb.annual_buyer[0].total / 12), delta(ra.annual_buyer[0].total / 12, rb.annual_buyer[0].total / 12)],
    ['Total interest', h.fmtK(sa.total_interest), h.fmtK(sb.total_interest), delta(sa.total_interest, sb.total_interest, h.fmtK)],
    ['Federal tax saved', h.fmtK(sa.total_tax_savings), h.fmtK(sb.total_tax_savings), delta(sa.total_tax_savings, sb.total_tax_savings, h.fmtK)],
    ['Years compared', String(sa.years), String(sb.years), ''],
  ];
  const t = $('cmpTable');
  t.replaceChildren();
  const head = t.createTHead().insertRow();
  for (const x of ['', `A: ${nameFor(a.value)}`, `B: ${nameFor(b.value)}`, 'B compared with A']) head.append(el('th', { scope: 'col', textContent: x }));
  const body = t.createTBody();
  for (const [label, x, y, d] of rows) {
    const tr = body.insertRow();
    tr.append(el('th', { scope: 'row', textContent: label }));
    tr.insertCell().textContent = x; tr.insertCell().textContent = y; tr.insertCell().textContent = d;
  }

  const diff = inputDiff(va, vb);
  $('cmpInputs').replaceChildren(...(diff.length
    ? diff.map(d => el('li', {}, el('span', { textContent: `${d.label}: ` }), el('b', { textContent: h.valueText(d.key, d.a) }),
        document.createTextNode(' → '), el('b', { textContent: h.valueText(d.key, d.b) })))
    : [el('li', { textContent: 'The two have the same inputs.' })]));

  const c = palette();
  const pts = r => r.charts.net_worth_buy.map((v, i) => [i + 1, v - r.charts.net_worth_rent[i]]);
  draw('chartScenarios', yearOption({
    title: 'How far buying is ahead, A and B', startYear: Math.min(sa.start_year, sb.start_year),
    xMax: Math.max(sa.years, sb.years) + 0.5, zoom: false, fmt: h.fmt, money: h.fmtK,
    tipTitle: x => `Year ${x}`,
    series: [
      { name: `A: ${nameFor(a.value)}`, data: pts(ra), color: c.series[0] },
      { name: `B: ${nameFor(b.value)}`, data: pts(rb), color: c.series[1], dash: true },
    ],
  }));
}

export function renderScenarios() { renderList(); renderCompare(); }

export function setupScenarios(helpers) {
  h = helpers;
  list = (() => { try { return load(localStorage); } catch { return []; } })();
  $('saveForm').addEventListener('submit', e => {
    e.preventDefault();
    const name = $('scenarioName').value;
    const replacing = list.some(s => s.name.toLowerCase() === name.trim().replace(/\s+/g, ' ').toLowerCase());
    const out = addScenario(list, name, h.current());
    const msg = $('saveMsg');
    if (out.error) { msg.textContent = out.error; msg.className = 'save-msg error'; return; }
    list = out.list;
    if (!persist()) { msg.textContent = 'This browser would not save it (storage is full or blocked).'; msg.className = 'save-msg error'; return; }
    msg.textContent = `${replacing ? 'Updated' : 'Saved'} "${list[0].name}".`;
    msg.className = 'save-msg';
    $('scenarioName').value = '';
    $('cmpB').value = list[0].id;
    renderScenarios();
  });
  $('cmpA').addEventListener('change', renderCompare);
  $('cmpB').addEventListener('change', renderCompare);
  $('btnSwapCmp').addEventListener('click', () => { const x = $('cmpA').value; $('cmpA').value = $('cmpB').value; $('cmpB').value = x; renderCompare(); });
  // Another tab saved or deleted a scenario
  window.addEventListener('storage', e => { if (e.key === 'hd-scenarios-v1') { list = load(localStorage); renderScenarios(); } });
}

export { copy, linkFor };
