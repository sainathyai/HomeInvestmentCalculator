// Chart helpers on ECharts (vendored, loaded as a classic script before the modules).
// Year charts share one x axis in years (months are twelfths), so one crosshair and one
// zoom can follow the pointer across every chart in the group.

const E = () => window.echarts;
export const GROUP = 'years';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const instances = {};
let pointerIn = null;   // id of the chart under the pointer
let handlers = { hover: () => {}, pin: () => {}, zoom: () => {} };
export function setHandlers(h) { handlers = { ...handlers, ...h }; }

export function palette() {
  const dark = document.documentElement.getAttribute('data-theme') === 'dark';
  return {
    dark,
    surface: dark ? '#0d1120' : '#ffffff',
    grid: dark ? 'rgba(255,255,255,.08)' : 'rgba(0,0,0,.07)',
    text: dark ? '#9aadc8' : '#6B7280',
    ink: dark ? '#eef2f9' : '#111827',
    // Categorical slots 1-7 in fixed order (validated reference palette), light or dark steps
    series: dark
      ? ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef']
      : ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2'],
    // Diverging poles for the net-worth gap: buying ahead / renting ahead
    gapBuy: dark ? '#338ced' : '#257de0',
    gapRent: dark ? '#e76624' : '#f47230',
  };
}

/** Create or update a chart in place. group: join the shared crosshair and zoom. */
export function draw(id, option, { group = false } = {}) {
  const el = document.getElementById(id);
  let c = instances[id];
  if (c && c.getDom() !== el) { c.dispose(); c = null; }
  if (!c) {
    c = E().init(el, null, { renderer: 'canvas' });
    instances[id] = c;
    if (group) {
      c.group = GROUP;
      // Linked charts also get axis-pointer updates; only the chart under the pointer reports the
      // year, or a yearly chart with no point at a month would clear what a monthly chart just set.
      c.getZr().on('mousemove', () => { pointerIn = id; });
      c.getZr().on('globalout', () => { if (pointerIn === id) { pointerIn = null; handlers.hover(null, id); } });
      c.on('updateAxisPointer', e => {
        if (pointerIn !== id) return;
        const v = e.axesInfo?.[0]?.value;
        if (v != null) handlers.hover(v, id);
      });
      c.getZr().on('click', () => handlers.pin(id));
      c.on('datazoom', () => {
        const dz = c.getOption().dataZoom?.[0];
        if (dz) handlers.zoom(dz.startValue, dz.endValue, id);
      });
    }
  }
  c.setOption(option, { notMerge: true });
  if (group) E().connect(GROUP);
  return c;
}

export function resize(ids) {
  for (const [id, c] of Object.entries(instances)) if (!ids || ids.includes(id)) c.resize();
}
export function disposeAll() { Object.values(instances).forEach(c => c.dispose()); for (const k in instances) delete instances[k]; }
window.addEventListener('resize', () => resize());

/** Year label for an x value: whole years, or a month inside a year. */
export function xLabel(x, startYear) {
  const m = Math.round(x * 12);
  if (m % 12 === 0) return `Year ${m / 12} (${startYear + m / 12 - 1})`;
  return `Year ${Math.ceil(m / 12)}, ${MONTHS[(m - 1) % 12]} ${startYear + Math.floor((m - 1) / 12)}`;
}

const esc = s => String(s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));

/** Table view for the toolbox: one row per x value, one column per series (from our series config). */
function tableView(fmtX, fmtY, cfg, xName) {
  return () => {
    const series = cfg.filter(s => s.data?.length);
    const xs = [...new Set(series.flatMap(s => s.data.map(d => d[0])))].sort((a, b) => a - b);
    const cell = (s, x) => {
      const i = s.data.findIndex(d => d[0] === x);
      if (i < 0 || s.data[i][1] == null) return '';
      return s.tipText?.[i] ?? fmtY(s.data[i][1]);
    };
    const head = `<tr><th>${esc(xName)}</th>${series.map(s => `<th>${esc(s.name)}</th>`).join('')}</tr>`;
    const rows = xs.map(x => `<tr><td>${esc(fmtX(x))}</td>${series.map(s => `<td>${esc(cell(s, x))}</td>`).join('')}</tr>`).join('');
    return `<div class="dv-wrap"><table class="dv-table">${head}${rows}</table></div>`;
  };
}

/**
 * Option for a chart with years on the x axis.
 * series: [{ name, data: [[x, y]...], kind: 'line'|'bar'|'area', color, dash, stack, side, z }]
 * side ('buy'|'rent') lets the Show filter hide one side when a chart has both.
 */
export function yearOption({
  title, series, money, fmt, startYear, xMax, xMin = 0, zoom = null, slider = false,
  side = 'both', markLines = [], note = null, hideZero = false, xName = 'Year', tipTitle = null, visualMap = null, height = null,
}) {
  const c = palette();
  const sides = new Set(series.map(s => s.side).filter(Boolean));
  const selected = {};
  if (sides.size === 2 && side !== 'both') for (const s of series) if (s.side && s.side !== side) selected[s.name] = false;

  const out = series.map((s, i) => {
    const base = {
      name: s.name, data: s.data, z: s.z ?? 2, stack: s.stack, emphasis: { focus: s.focus ?? 'series' },
      // Stack on the series below even when values change sign (the default stacks by sign).
      ...(s.stack ? { stackStrategy: 'all' } : {}),
      color: s.color,
    };
    if (s.kind === 'bar') {
      return { ...base, type: 'bar', barMaxWidth: 26, itemStyle: { color: s.color, borderColor: c.surface, borderWidth: 1, borderRadius: s.stack ? 0 : [4, 4, 0, 0] } };
    }
    return {
      ...base, type: 'line', showSymbol: false, symbolSize: 8, smooth: 0.2,
      // With a visualMap the colour comes from the map, so none is set here.
      lineStyle: { width: s.width ?? 2, ...(s.color ? { color: s.color } : {}), type: s.dash ? [6, 4] : 'solid' },
      areaStyle: s.kind === 'area' ? { opacity: s.opacity ?? (s.stack ? 0.85 : 0.18), ...(s.color ? { color: s.color } : {}) } : undefined,
      ...(i === 0 && markLines.length ? { markLine: {
        symbol: 'none', silent: true,
        lineStyle: { color: c.ink, type: [4, 3], width: 1 },
        label: { color: c.ink, fontWeight: 600, fontSize: 11, formatter: p => p.data.label, position: 'insideEndTop' },
        data: markLines.map(m => ({ xAxis: m.x, label: m.label })),
      } } : {}),
    };
  });

  const zoomRange = zoom ? { startValue: zoom[0], endValue: zoom[1] } : {};
  const dataZoom = zoom === false ? [] : [
    { type: 'inside', xAxisIndex: 0, filterMode: 'none', zoomOnMouseWheel: false, moveOnMouseMove: false, moveOnMouseWheel: false, ...zoomRange },
    ...(slider ? [{ type: 'slider', xAxisIndex: 0, filterMode: 'none', height: 18, bottom: 8, ...zoomRange,
      borderColor: c.grid, textStyle: { color: c.text, fontSize: 10 }, labelFormatter: v => `Yr ${Math.round(v)}`,
      fillerColor: c.dark ? 'rgba(51,140,237,.18)' : 'rgba(37,125,224,.12)', handleStyle: { color: c.surface, borderColor: c.text },
      dataBackground: { lineStyle: { color: c.text, opacity: 0.4 }, areaStyle: { opacity: 0 } } }] : []),
  ];

  const fmtX = tipTitle || (x => xLabel(x, startYear));
  return {
    animationDuration: 300, animationDurationUpdate: 300,
    textStyle: { fontFamily: 'Inter, system-ui, sans-serif' },
    aria: { enabled: true },
    title: { text: title, left: 0, top: 0, textStyle: { color: c.ink, fontSize: 13, fontWeight: 600 } },
    legend: { top: 24, left: 0, icon: 'roundRect', itemWidth: 12, itemHeight: 8, textStyle: { color: c.text, fontSize: 11 }, selected,
      data: series.filter(s => s.legend !== false).map(s => s.name) },
    toolbox: {
      right: 0, top: 0, itemSize: 13, iconStyle: { borderColor: c.text },
      feature: {
        dataView: { readOnly: true, title: 'Table view', lang: ['Table view', 'Close', 'Refresh'],
          backgroundColor: c.surface, textColor: c.ink, buttonColor: '#007a6a',
          optionToContent: tableView(fmtX, fmt, series, xName) },
        saveAsImage: { title: 'Save image', backgroundColor: c.surface, name: (title || 'chart').toLowerCase().replace(/[^a-z0-9]+/g, '-') },
      },
    },
    grid: { left: 4, right: 12, top: 62, bottom: slider ? 58 : 30, containLabel: true },
    tooltip: {
      trigger: 'axis', confine: true,
      axisPointer: { type: 'line', snap: true, lineStyle: { color: c.text, width: 1 } },
      backgroundColor: c.surface, borderColor: c.grid, textStyle: { color: c.ink, fontSize: 12 },
      formatter: ps => {
        if (!ps.length) return '';
        const x = ps[0].value[0];
        const rows = ps.filter(p => p.value[1] != null && !(hideZero && p.value[1] === 0) && series[p.seriesIndex]?.tip !== false)
          // A series may give its own tooltip text per point (tipText), e.g. a stacked band's range.
          .map(p => {
            const own = series[p.seriesIndex]?.tipText?.[p.dataIndex];
            return `${p.marker}${esc(p.seriesName)}: <b>${esc(own ?? fmt(p.value[1]))}</b>`;
          });
        const extra = note ? note(x) : '';
        return `<div class="tip-title">${esc(fmtX(x))}</div>${rows.join('<br>')}${extra ? `<div class="tip-note">${esc(extra)}</div>` : ''}`;
      },
    },
    xAxis: {
      type: 'value', min: xMin, max: xMax, minInterval: 1, name: xName, nameLocation: 'middle', nameGap: 24,
      nameTextStyle: { color: c.text, fontSize: 10 },
      axisLabel: { color: c.text, fontSize: 10, formatter: v => (Number.isInteger(v) ? v : '') },
      axisLine: { lineStyle: { color: c.grid } }, axisTick: { show: false }, splitLine: { show: false },
    },
    yAxis: {
      type: 'value', axisLabel: { color: c.text, fontSize: 10, formatter: v => money(v) },
      splitLine: { lineStyle: { color: c.grid } },
    },
    dataZoom,
    ...(visualMap ? { visualMap } : {}),
    series: out,
  };
}

/** Horizontal bars around zero (sensitivity). rows: [{ label, low, high, lowText, highText }] */
export function tornadoOption({ title, rows, fmt, money, lowName, highName }) {
  const c = palette();
  const cats = rows.map(r => r.label);
  return {
    animationDuration: 300,
    textStyle: { fontFamily: 'Inter, system-ui, sans-serif' },
    aria: { enabled: true },
    title: { text: title, left: 0, top: 0, textStyle: { color: c.ink, fontSize: 13, fontWeight: 600 } },
    legend: { top: 24, left: 0, icon: 'roundRect', itemWidth: 12, itemHeight: 8, textStyle: { color: c.text, fontSize: 11 } },
    grid: { left: 4, right: 16, top: 60, bottom: 24, containLabel: true },
    tooltip: {
      trigger: 'axis', axisPointer: { type: 'shadow' }, confine: true,
      backgroundColor: c.surface, borderColor: c.grid, textStyle: { color: c.ink, fontSize: 12 },
      formatter: ps => {
        const r = rows[ps[0].dataIndex];
        return `<div class="tip-title">${esc(r.label)}</div>${ps.map(p => `${p.marker}${esc(p.seriesName)} (${esc(p.seriesIndex ? r.highText : r.lowText)}): <b>${esc(fmt(p.value))}</b>`).join('<br>')}`;
      },
    },
    xAxis: { type: 'value', name: 'Change in how far buying ends ahead', nameLocation: 'middle', nameGap: 24,
      nameTextStyle: { color: c.text, fontSize: 10 },
      axisLabel: { color: c.text, fontSize: 10, formatter: v => money(v) }, splitLine: { lineStyle: { color: c.grid } } },
    yAxis: { type: 'category', data: cats, inverse: true, axisLabel: { color: c.ink, fontSize: 11 },
      axisTick: { show: false }, axisLine: { lineStyle: { color: c.text } } },
    series: [
      // Both bars start at zero on the same row; the change is never stacked.
      { name: lowName, type: 'bar', data: rows.map(r => r.low), barMaxWidth: 18, itemStyle: { color: c.series[0], borderRadius: 4, borderColor: c.surface, borderWidth: 1 } },
      { name: highName, type: 'bar', barGap: '-100%', data: rows.map(r => r.high), barMaxWidth: 18, itemStyle: { color: c.series[1], borderRadius: 4, borderColor: c.surface, borderWidth: 1 } },
    ],
  };
}
