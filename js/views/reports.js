// How well the predicted strength matches what actually happened.
import { api, el, fill, svg } from '../util.js';
const tile = (label, value) => el('div', { class: 'tile' }, [el('div', { class: 'label' }, label), el('div', { class: 'value' }, value)]);
const pct = v => (v === null ? '—' : `${(100 * v).toFixed(1)}%`);

function chart(bins) {
  const W = 480, H = 400, M = { l: 44, r: 14, t: 14, b: 40 }, low = Math.min(0.6, ...bins.flatMap(b => [b.mean_predicted, b.observed])) - 0.02;
  const x = v => M.l + (v - low) / (1 - low) * (W - M.l - M.r), y = v => H - M.b - (v - low) / (1 - low) * (H - M.t - M.b), axis = svg('g', { class: 'axis' });
  const text = (s, at) => { const t = svg('text', at); t.textContent = s; return t; };
  for (let v = Math.ceil(low * 10) / 10; v <= 1.001; v += 0.1) axis.append(svg('line', { class: 'gridline', x1: M.l, x2: W - M.r, y1: y(v), y2: y(v) }), text(v.toFixed(1), { x: M.l - 6, y: y(v) + 4, 'text-anchor': 'end' }), text(v.toFixed(1), { x: x(v), y: H - M.b + 16, 'text-anchor': 'middle' }));
  axis.append(text('predicted', { x: (W + M.l) / 2, y: H - 6, 'text-anchor': 'middle' }), text('right', { x: 4, y: 11 }));
  const s = svg('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Observed pass rate against predicted strength' }, [axis, svg('line', { class: 'ref', x1: x(low), y1: y(low), x2: x(1), y2: y(1) }),
    svg('path', { d: bins.map((b, i) => `${i ? 'L' : 'M'}${x(b.mean_predicted)},${y(b.observed)}`).join(' '), fill: 'none', stroke: 'var(--series-1)', 'stroke-width': 2 })]);
  for (const b of bins) { const c = svg('circle', { cx: x(b.mean_predicted), cy: y(b.observed), r: 5, fill: 'var(--series-1)', stroke: 'var(--bg)', 'stroke-width': 2 }), t = svg('title'); t.textContent = `${b.label}: ${b.n} reviews, predicted ${pct(b.mean_predicted)}, passed ${pct(b.observed)}`; c.append(t); s.append(c); }
  return el('div', { class: 'chart', style: 'max-width:480px' }, s);
}

export async function render(root) {
  const t = await api('/api/reports/calibration'), o = t.overall, rows = t.bins.filter(b => b.n);
  fill(root, el('p', { class: 'crumbs' }, el('a', { href: '#/progress' }, '‹ Progress')), el('h1', {}, 'How accurate the predictions are'),
    el('p', { class: 'lede' }, 'Before each review the app predicts your chance of getting the ayah right. This compares those predictions with what happened: Hard and Good both count as right.'),
    el('div', { class: 'tiles' }, [tile('Reviews compared', o.n.toLocaleString()), tile('Predicted right', pct(o.mean_predicted)), tile('Actually right', pct(o.observed)), tile('Memory settings', t.parameters === 'fitted' ? 'Fitted to you' : 'Standard')]),
    t.note ? el('p', { class: 'notice' }, o.observed > o.mean_predicted ? 'You get more right than predicted. Either you know these well, or some slips go by unmarked, or you look at the page before reciting. The predictions improve once they are fitted to you.' : 'You get fewer right than predicted. The predictions improve once they are fitted to you.') : null,
    rows.length ? el('p', { class: 'muted' }, 'Points on the dashed line mean a prediction was exactly right. Above it, you did better.') : null,
    rows.length ? chart(rows) : el('p', { class: 'empty' }, 'Nothing to compare yet. This fills in once ayahs have been reviewed on a later day than they were added.'),
    rows.length ? el('div', { class: 'table-wrap' }, el('table', {}, [el('thead', {}, el('tr', {}, ['Predicted', 'Reviews', 'On average', 'Right'].map((h, i) => el('th', { class: i ? 'num' : '' }, h)))),
      el('tbody', {}, rows.map(b => el('tr', {}, [el('td', {}, b.label), el('td', { class: 'num' }, b.n), el('td', { class: 'num' }, pct(b.mean_predicted)), el('td', { class: 'num' }, pct(b.observed))])))])) : null,
    el('h2', {}, 'Fitting the predictions to you'),
    el('p', { class: 'muted' }, t.fit_reviews >= t.min_reviews_for_refit ? `You have ${t.fit_reviews.toLocaleString()} usable reviews, enough to fit the predictions to your own memory. That runs on your laptop: “python -m hifz refit-app”. The result syncs back here.`
      : `This needs ${t.min_reviews_for_refit} reviews of ayahs on a later day than they were added. You have ${t.fit_reviews.toLocaleString()} so far.`));
}
