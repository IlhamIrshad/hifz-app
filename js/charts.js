// Load charts: daily pages over the next N days, with the daily budget as a dashed reference line.
// One series -> columns with a per-column tooltip; two series -> lines with a crosshair tooltip.
import { el, svg, fmtDate } from './util.js';

const W = 720, H = 220, M = { top: 18, right: 14, bottom: 26, left: 34 };

function niceMax(v) {
  if (v <= 0) return 1;
  const steps = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
  const mag = 10 ** Math.floor(Math.log10(v));
  for (const s of steps) if (s * mag >= v) return s * mag;
  return 10 * mag;
}

function frame(n, maxY, budget) {
  const top = niceMax(Math.max(maxY, budget || 0) * 1.08);
  const x = i => M.left + (i + 0.5) * (W - M.left - M.right) / n;
  const y = v => H - M.bottom - (v / top) * (H - M.top - M.bottom);
  const g = svg('g', { class: 'axis' });
  const ticks = 4;
  for (let k = 0; k <= ticks; k++) {
    const v = top * k / ticks;
    g.append(svg('line', { class: 'gridline', x1: M.left, x2: W - M.right, y1: y(v), y2: y(v) }));
    const t = svg('text', { x: M.left - 6, y: y(v) + 4, 'text-anchor': 'end' }); t.textContent = +v.toFixed(1); g.append(t);
  }
  return { x, y, g, top };
}

function xLabels(g, data, x) {
  const every = Math.ceil(data.length / 7);
  data.forEach((d, i) => {
    if (i % every) return;
    const t = svg('text', { x: x(i), y: H - 8, 'text-anchor': 'middle' });
    t.textContent = i === 0 ? 'today' : fmtDate(d.date, { day: 'numeric', month: 'short' });
    g.append(t);
  });
}

function refLine(s, y, budget) {
  if (!budget) return;
  s.append(svg('line', { class: 'ref', x1: M.left, x2: W - M.right, y1: y(budget), y2: y(budget) }));
  const t = svg('text', { class: 'ref-label', x: W - M.right, y: y(budget) - 5, 'text-anchor': 'end' });
  t.textContent = `daily budget ${budget}`;
  s.append(t);
}

function tooltipFor(box) {
  const tip = el('div', { class: 'tooltip', hidden: true });
  box.append(tip);
  return {
    show(html, px, py) {
      tip.innerHTML = html; tip.hidden = false;
      const r = box.getBoundingClientRect();
      tip.style.left = `${(px / W) * r.width}px`;
      tip.style.top = `${(py / H) * r.height}px`;
    },
    hide() { tip.hidden = true; },
  };
}

function table(data, cols) {
  return el('details', {}, [
    el('summary', {}, 'Show as table'),
    el('div', { class: 'table-wrap' }, el('table', {}, [
      el('thead', {}, el('tr', {}, [el('th', {}, 'Date'), ...cols.map(c => el('th', { class: 'num' }, c.label))])),
      el('tbody', {}, data.map(d => el('tr', {}, [el('td', {}, fmtDate(d.date)), ...cols.map(c => el('td', { class: 'num' }, d[c.key].toFixed(2)))]))),
    ])),
  ]);
}

// data: [{date, pages}]
export function loadColumns(data, budget) {
  const box = el('div', { class: 'chart' });
  const { x, y, g } = frame(data.length, Math.max(...data.map(d => d.pages), 0), budget);
  const s = svg('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Forecast daily load in pages' }, [g]);
  const band = (W - M.left - M.right) / data.length;
  const bw = Math.min(16, band - 2);
  data.forEach((d, i) => {
    if (d.pages <= 0) return;
    const h = H - M.bottom - y(d.pages);
    const r = Math.min(3, h / 2, bw / 2);
    const x0 = x(i) - bw / 2, y0 = y(d.pages), yb = H - M.bottom;
    s.append(svg('path', {
      d: `M${x0},${yb} V${y0 + r} Q${x0},${y0} ${x0 + r},${y0} H${x0 + bw - r} Q${x0 + bw},${y0} ${x0 + bw},${y0 + r} V${yb} Z`,
      fill: 'var(--series-1)',
    }));
  });
  refLine(s, y, budget);
  xLabels(g, data, x);
  const tip = tooltipFor(box);
  data.forEach((d, i) => {
    const hit = svg('rect', { class: 'hit', x: x(i) - band / 2, y: M.top, width: band, height: H - M.top - M.bottom });
    hit.addEventListener('mouseenter', () => tip.show(`<b>${fmtDate(d.date)}</b><br>${d.pages.toFixed(2)} pages`, x(i), y(d.pages)));
    hit.addEventListener('mouseleave', () => tip.hide());
    s.append(hit);
  });
  box.prepend(s);
  return el('div', {}, [box, table(data, [{ key: 'pages', label: 'Pages' }])]);
}

// data: [{date, current, with_new}]
export function loadLines(data, budget, series) {
  const box = el('div', { class: 'chart' });
  const maxY = Math.max(...data.flatMap(d => series.map(sr => d[sr.key])), 0);
  const { x, y, g } = frame(data.length, maxY, budget);
  const s = svg('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Forecast daily load with and without the new material' }, [g]);
  refLine(s, y, budget);
  for (const sr of series) {
    const d = data.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p[sr.key]).toFixed(1)}`).join(' ');
    s.append(svg('path', { d, fill: 'none', stroke: sr.color, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
  }
  xLabels(g, data, x);
  const cross = svg('line', { class: 'cross', y1: M.top, y2: H - M.bottom, visibility: 'hidden' });
  const dots = series.map(sr => svg('circle', { r: 4, fill: sr.color, stroke: 'var(--bg)', 'stroke-width': 2, visibility: 'hidden' }));
  s.append(cross, ...dots);
  const tip = tooltipFor(box);
  const band = (W - M.left - M.right) / data.length;
  data.forEach((p, i) => {
    const hit = svg('rect', { class: 'hit', x: x(i) - band / 2, y: M.top, width: band, height: H - M.top - M.bottom });
    hit.addEventListener('mouseenter', () => {
      cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.setAttribute('visibility', 'visible');
      dots.forEach((dot, k) => { dot.setAttribute('cx', x(i)); dot.setAttribute('cy', y(p[series[k].key])); dot.setAttribute('visibility', 'visible'); });
      tip.show(`<b>${fmtDate(p.date)}</b><br>` + series.map(sr => `${sr.label}: ${p[sr.key].toFixed(2)} pages`).join('<br>'),
        x(i), y(Math.max(...series.map(sr => p[sr.key]))));
    });
    hit.addEventListener('mouseleave', () => { tip.hide(); cross.setAttribute('visibility', 'hidden'); dots.forEach(d => d.setAttribute('visibility', 'hidden')); });
    s.append(hit);
  });
  box.prepend(s);
  const legend = el('div', { class: 'chart-legend' }, series.map(sr => el('span', {}, [el('i', { style: `background:${sr.color}` }), sr.label])));
  return el('div', {}, [legend, box, table(data, series)]);
}
