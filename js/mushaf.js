// Mushaf page with an SVG overlay of ayah rectangles, and the cue crop.
import { el, svg } from './util.js';

let uid = 0;

// page: {page, width, height, image, ayahs: [{id, rects, ...}]}
// opts.classes(a) -> extra classes for an ayah group; opts.tappable(a) -> bool; opts.onTap(id, group)
// opts.focus: set of ayah ids to keep bright (everything else is dimmed)
export function pageView(page, opts = {}) {
  const box = el('div', { class: 'page', style: `aspect-ratio:${page.width}/${page.height}` });  // keeps its shape before the picture is there
  const img = el('img', { src: page.image, alt: `Mushaf page ${page.page}`, loading: 'lazy', width: page.width, height: page.height });
  const s = svg('svg', { viewBox: `0 0 ${page.width} ${page.height}`, preserveAspectRatio: 'none' });
  if (opts.focus) {
    const id = `m${++uid}`;
    const mask = svg('mask', { id }, [svg('rect', { width: page.width, height: page.height, fill: 'white' })]);
    for (const a of page.ayahs) if (opts.focus.has(a.id))
      for (const [x, y, w, h] of a.rects) mask.append(svg('rect', { x, y: y + 3, width: w, height: h - 6, rx: 10, fill: 'black' }));
    s.append(svg('defs', {}, [mask]), svg('rect', { class: 'dimmer', width: page.width, height: page.height, mask: `url(#${id})` }));
  }
  for (const a of page.ayahs) {
    const tap = opts.tappable ? opts.tappable(a) : false;
    const g = svg('g', { class: ['ay', tap ? 'tap' : '', ...(opts.classes ? opts.classes(a) : [])].join(' '), 'data-id': a.id });
    if (tap) { g.setAttribute('role', 'button'); g.setAttribute('tabindex', '0'); }
    const t = svg('title'); t.textContent = a.ref || `${a.surah}:${a.ayah}`; g.append(t);
    for (const [x, y, w, h] of a.rects) g.append(svg('rect', { x, y: y + 3, width: w, height: h - 6, rx: 10 }));
    s.append(g);
  }
  if (opts.onTap) {
    const fire = e => {
      const g = e.target.closest('.ay.tap');
      if (!g) return;
      e.preventDefault();
      opts.onTap(+g.dataset.id, g);
    };
    s.addEventListener('click', fire);
    s.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') fire(e); });
  }
  box.append(img, s);
  if (opts.label) box.append(el('span', { class: 'label' }, opts.label));
  return box;
}

// cue: {kind: 'surah', name} | {kind: 'ayah', ayah: {rects, ...}, page: {width, height, image}}
export function cueView(cue) {
  if (cue.kind === 'surah') {
    return el('div', { class: 'cue-surah' }, ['Start of surah', el('b', {}, cue.name)]);
  }
  const { ayah, page } = cue;
  const pad = 14;
  const x0 = Math.max(0, Math.min(...ayah.rects.map(r => r[0])) - pad);
  const y0 = Math.max(0, Math.min(...ayah.rects.map(r => r[1])) - pad);
  const x1 = Math.min(page.width, Math.max(...ayah.rects.map(r => r[0] + r[2])) + pad);
  const y1 = Math.min(page.height, Math.max(...ayah.rects.map(r => r[1] + r[3])) + pad);
  const id = `c${++uid}`;
  const clip = svg('clipPath', { id }, ayah.rects.map(([x, y, w, h]) => svg('rect', { x: x - 6, y, width: w + 12, height: h, rx: 8 })));
  return svg('svg', { viewBox: `${x0} ${y0} ${x1 - x0} ${y1 - y0}`, role: 'img', 'aria-label': `Cue: ayah ${ayah.ref}` }, [
    svg('defs', {}, [clip]),
    svg('image', { href: page.image, x: 0, y: 0, width: page.width, height: page.height, 'clip-path': `url(#${id})` }),
  ]);
}
