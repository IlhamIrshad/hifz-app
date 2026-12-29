// Stuck while reciting. When the second listener knows where someone is, a peek offers just the ayah they need, covered
// until they ask for it. Otherwise it opens the passage's pages with every ayah covered. A recording carries on underneath.
import { likelyPage } from '../core/listening.js';
import { openBig } from './bigpages.js';
import { cueView, pageView } from './mushaf.js';
import { device } from './device.js';
import { api, el, fill, svg } from './util.js';

// shown: ids uncovered so far, kept between looks. mark(id) marks one Again. recording() says whether one is running.
// where: { id, word, of, ago, inside, jump } from the listener, or null. jump: { id, to } when they left ayah `id` for another verse.
export function peek(what) { return what.where && (what.where.inside || what.where.jump) ? byPlace(what) : onPages(what); }

const still = recording => (recording() ? el('p', { class: 'still' }, [el('i', { class: 'rec-dot on', 'aria-hidden': 'true' }), 'Still recording']) : null);

async function byPlace(what) {
  const { pages, gradable, shown, where, recording, mark } = what, mine = pages.flatMap(p => p.ayahs).filter(a => a.in_passage).map(a => a.id), first = Math.min(...mine), last = Math.max(...mine, what.limit || 0), all = { has: id => id >= first && id <= last }, ref = id => device.api.mushaf.ref(id), can = id => gradable.has(id) || (id > Math.max(...mine) && id <= last);  // reciting on is graded too
  const finished = where.of && where.word >= where.of, jump = where.jump && all.has(where.jump.id) ? where.jump : null;
  let target = jump ? jump.id : finished ? Math.min(where.id + 1, last) : where.id, open = false;
  const said = jump ? jump.id - 1 : finished ? where.id : where.id - 1, before = () => (all.has(target - 1) && (target - 1 <= said || shown.has(target - 1)) ? target - 1 : null), pictures = new Map();
  const picture = async id => { if (!pictures.has(id)) pictures.set(id, (await api(`/api/crops?refs=${ref(id)}`))[0]); const c = pictures.get(id); return el('div', { class: 'crop' }, cueView({ kind: 'ayah', ayah: c.ayah, page: c.page })); };
  const body = el('div', { class: 'sheet-body peek' }), box = el('div', { class: 'fullpage sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Peek at one ayah' }, [
    el('div', { class: 'big-top' }, [el('button', { class: 'small', 'aria-label': 'Close', onclick: () => close() }, '✕'), el('b', {}, 'Stuck?'), el('span')]), body]);
  async function draw() {
    const id = target, prev = before(), was = prev && await picture(prev), now = open && await picture(id);
    if (id !== target) return;
    const say = jump ? (id === jump.id ? 'The one you need' : id < jump.id ? 'Before that' : 'After that') : id === where.id ? (finished ? 'The one you just recited' : 'The one you were on') : id === where.id + 1 ? 'Next' : id < where.id ? 'Before that' : 'After that';
    fill(body, still(recording), el('p', { class: 'muted' }, jump ? `I last heard you at ${ref(where.id)}. It sounds as if you jumped to ${ref(jump.to)} when ${ref(jump.id)} was next.` : `I last heard you at ${ref(where.id)}.`),
      prev ? [el('h2', {}, `Up to ${ref(prev)}`), was] : null,
      el('h2', {}, [`${say}: `, ref(id)]),
      open ? now : el('button', { class: 'covered-one', onclick: () => { open = true; shown.add(id); draw(); } }, `Show ${ref(id)}`),
      open ? el('div', { class: 'stack' }, [can(id) ? el('button', { class: 'btn primary big', onclick: () => { mark(id, jump?.id === id ? ref(jump.to) : null); close(); } }, `Mark ${ref(id)} Again, carry on`) : null, el('button', { class: 'big', onclick: () => close() }, 'Carry on without marking')]) : null,
      el('div', { class: 'two peek-steps' }, [el('button', { disabled: !all.has(id - 1), onclick: () => go(id - 1) }, all.has(id - 1) ? `‹ ${ref(id - 1)}` : '‹'), el('button', { disabled: !all.has(id + 1), onclick: () => go(id + 1) }, all.has(id + 1) ? `${ref(id + 1)} ›` : '›')]),
      el('button', { class: 'plainrow', onclick: () => { close(); onPages({ ...what, last: jump ? jump.id - 1 : where.id }); } }, 'Not where I am: find it on the page'));
  }
  const go = id => { target = id; open = false; draw(); };
  const keys = e => { if (e.key === 'Escape') close(); }; let alive = true;
  function close() { if (!alive) return; alive = false; removeEventListener('keydown', keys); removeEventListener('hashchange', close); box.remove(); if (!document.querySelector('.fullpage')) document.documentElement.classList.remove('has-sheet'); }
  addEventListener('keydown', keys); addEventListener('hashchange', close);
  await draw(); document.body.append(box); document.documentElement.classList.add('has-sheet'); body.querySelector('.covered-one')?.focus({ preventScroll: true });
}

function onPages({ pages, gradable, shown, last = null, seconds = null, recording = () => false, mark }) {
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
    return [still(recording),
      now ? el('div', { class: 'big-bar' }, [next ? el('button', { onclick: () => look(next) }, `Show ${ref(next)}`) : el('span', {}, ref(now)),
        gradable.has(now) ? el('button', { class: 'primary', onclick: () => { mark(now); close(); } }, `Mark ${ref(now)} Again, carry on`) : el('button', { class: 'primary', onclick: close }, 'Carry on')])
        : el('div', { class: 'big-bar' }, el('span', {}, 'Tap the ayah you need. The others stay covered.'))].filter(Boolean);
  };
  big = openBig({ pages, start: likelyPage(pages, seconds, last), view, foot, what: 'Peek at the mushaf' });
  return big;
}
