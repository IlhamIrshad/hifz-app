// Stuck while reciting: the passage's pages, full screen, with every ayah covered. A tap uncovers one ayah, so the answer
// shows without giving the rest away. A recording carries on underneath.
import { likelyPage } from '../core/listening.js';
import { openBig } from './bigpages.js';
import { pageView } from './mushaf.js';
import { el, svg } from './util.js';

// shown: ids uncovered so far, kept between looks. mark(id) marks one Again. recording() says whether one is running.
export function peek({ pages, gradable, shown, last = null, seconds = null, recording = () => false, mark }) {
  let now = null, big = null; const groups = new Map(), all = new Map(pages.flatMap(p => p.ayahs).filter(a => a.in_passage).map(a => [a.id, a])), ref = id => `${all.get(id).surah}:${all.get(id).ayah}`;
  const look = id => { shown.add(id); now = id; for (const [k, g] of groups) g.setAttribute('class', `ay tap cover ${shown.has(k) ? 'shown' : ''} ${k === now ? 'now' : ''}`); big.refresh(); };
  const view = page => {
    const v = pageView(page, { focus: new Set(all.keys()), classes: a => (a.in_passage ? ['cover', shown.has(a.id) ? 'shown' : ''] : []), tappable: a => a.in_passage, onTap: look });
    v.querySelectorAll('.ay.cover').forEach(g => {
      const id = +g.dataset.id, a = all.get(id), [x, y, w, h] = a.rects.reduce((m, r) => (r[2] > m[2] ? r : m)); groups.set(id, g);
      const t = svg('text', { x: x + w / 2, y: y + h / 2, 'text-anchor': 'middle', 'dominant-baseline': 'central' }); t.textContent = a.ayah; g.append(t);
    });
    return v;
  };
  const foot = close => {
    const next = now && all.has(now + 1) && pages[big?.page() ?? 0].ayahs.some(a => a.id === now + 1) ? now + 1 : null;
    return [recording() ? el('p', { class: 'still' }, [el('i', { class: 'rec-dot on', 'aria-hidden': 'true' }), 'Still recording']) : null,
      now ? el('div', { class: 'big-bar' }, [next ? el('button', { onclick: () => look(next) }, `Show ${ref(next)}`) : el('span', {}, ref(now)),
        gradable.has(now) ? el('button', { class: 'primary', onclick: () => { mark(now); close(); } }, `Mark ${ref(now)} Again, carry on`) : el('button', { class: 'primary', onclick: close }, 'Carry on')])
        : el('div', { class: 'big-bar' }, el('span', {}, 'Tap the ayah you need. The others stay covered.'))].filter(Boolean);
  };
  big = openBig({ pages, start: likelyPage(pages, seconds, last), view, foot, what: 'Peek at the mushaf' });
  return big;
}
