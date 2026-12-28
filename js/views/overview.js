// Progress: how far along, how strong each page is, the days revised, and the surahs that need work.
import { api, el, fill, fmtDate } from '../util.js';
import { pagesText, plural } from '../../core/streak.js';
import { star } from '../star.js';
import { goalLine } from './goal.js';

export const STATE = { strong: 'Strong', holding: 'Holding', due: 'Revise now' };
const pct = (a, b) => { const v = 100 * a / b; return v > 0 && v < 1 ? 'Under 1%' : v < 100 && v > 99 ? '99%' : `${Math.round(v)}%`; };
const one = n => (n < 10 ? n.toFixed(1).replace(/\.0$/, '') : String(Math.round(n)));

const cells = pages => el('div', { class: 'cells-map' }, pages.map(p => {
  const say = `Page ${p.page}: ${p.state ? STATE[p.state] : 'not in your schedule'}${p.on && p.on < p.ayahs ? `, ${p.on} of ${p.ayahs} ayahs added` : ''}`;
  return el('a', { class: `pg ${p.state || 'none'}`, href: `#/page/${p.page}`, title: say, 'aria-label': say }, String(p.page));
}));
const key = () => el('p', { class: 'key' }, ['strong', 'holding', 'due'].map(s => el('span', {}, [el('i', { class: `pg ${s}` }), STATE[s]])));
const surahRow = s => el('li', {}, el('a', { href: `#/surah/${s.id}` }, [el('i', { class: `pg dot-${s.state} ${s.state}`, 'aria-hidden': 'true' }), el('b', {}, s.name), el('span', {}, s.due ? `${plural(s.due, 'ayah')} to revise` : STATE[s.state])]));

function juzBlock(j) {
  const sub = j.on === j.ayahs ? 'complete' : `${j.complete} of ${j.surahs} surahs`;
  return el('section', {}, [el('h2', { class: 'split' }, [`Juz ${j.juz}`, el('span', {}, j.surahs ? sub : pct(j.on, j.ayahs))]), cells(j.pages)]);
}
// Juz that haven't been started are only drawn when opened: that is 500 pages or so.
function others(list) {
  const body = el('div'), box = el('details', { class: 'plan' }, [el('summary', {}, `The other ${list.length} juz`), body]);
  box.addEventListener('toggle', () => { if (box.open && !body.firstChild) body.append(...list.map(j => { const inner = el('div'), d = el('details', {}, [el('summary', {}, `Juz ${j.juz}, pages ${j.pages[0].page} to ${j.pages.at(-1).page}`), inner]); d.addEventListener('toggle', () => { if (d.open && !inner.firstChild) inner.append(cells(j.pages)); }); return d; })); });
  return box;
}

function calendar(o) {
  const box = el('section'); let month = o.date.slice(0, 7), chosen = null;
  const name = m => new Date(`${m}-15T12:00:00`).toLocaleDateString('en-GB', { month: 'long', ...(m.slice(0, 4) === o.date.slice(0, 4) ? {} : { year: 'numeric' }) });
  const move = k => { const d = new Date(`${month}-15T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() + k); month = d.toISOString().slice(0, 7); chosen = null; draw(); };
  const words = iso => { const x = o.days[iso]; if (x) return [`${plural(x.passages, 'passage')}, ${pagesText(x.pages)}`, x.found ? `${plural(x.found, 'slip')} found` : '', x.repaired ? `${x.repaired} repaired` : ''].filter(Boolean).join(', '); return { rest: 'Covered by a rest day', break: 'On a break', free: 'Nothing was due', today: 'Not revised yet' }[o.marks[iso]] || 'Not revised'; };
  function draw() {
    const [y, m] = month.split('-').map(Number), count = new Date(Date.UTC(y, m, 0)).getUTCDate(), lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7, list = [];
    for (let n = 1; n <= count; n++) {
      const iso = `${month}-${String(n).padStart(2, '0')}`, x = o.days[iso], mark = o.marks[iso], label = `${fmtDate(iso, { day: 'numeric', month: 'long' })}: ${iso > o.date ? 'still to come' : words(iso)}`;
      const face = x ? star(x.pages >= o.full_day ? 'on' : 'half', null) : ['rest', 'break', 'free'].includes(mark) ? star('held') : String(n);
      list.push(el('li', { style: n === 1 ? `grid-column:${lead + 1}` : null }, el('button', { class: `day ${iso === o.date ? 'now' : ''}`, disabled: iso > o.date, 'aria-label': label, 'aria-pressed': chosen === iso, onclick: () => { chosen = chosen === iso ? null : iso; draw(); } }, face)));
    }
    const done = Object.keys(o.days).filter(d => d.startsWith(month)).length;
    fill(box, el('h2', { class: 'split' }, [name(month), el('span', { class: 'months' }, [el('button', { class: 'small', 'aria-label': 'Month before', disabled: !o.first_day || month <= o.first_day.slice(0, 7), onclick: () => move(-1) }, '‹'), el('button', { class: 'small', 'aria-label': 'Month after', disabled: month >= o.date.slice(0, 7), onclick: () => move(1) }, '›')])]),
      el('ol', { class: 'cal' }, list), el('p', { class: 'muted small-note', 'aria-live': 'polite' }, chosen ? `${fmtDate(chosen, { weekday: 'long', day: 'numeric', month: 'long' })}: ${words(chosen)}.` : `${plural(done, 'day')} revised. Dark stars are days of ${pagesText(o.full_day)} or more.`));
  }
  draw();
  return box;
}

const stat = (n, label, before) => el('div', {}, [el('b', {}, n), el('span', {}, label), before === null ? null : el('small', {}, `last week ${before}`)]);
function week(o) {
  const w = o.week, l = o.last_week.days ? o.last_week : null;
  return el('section', {}, [el('h2', {}, 'This week'), el('div', { class: 'stats' }, [
    stat(one(w.pages), 'pages recited', l && one(l.pages)), stat(w.found, 'slips found', l && l.found), stat(w.repaired, 'slips repaired', l && l.repaired)])]);
}

export function marksNote(c) {
  if (c.few) return el('section', {}, [el('h2', {}, 'Are the marks right?'), el('p', { class: 'note' }, `In ${c.n} repeat reviews you marked ${c.again ? `${c.again} Again` : 'no Again'} and ${c.hard} Hard. About ${c.expected} slips would be normal. You may simply know these well. If some could have gone by unnoticed, record your next passage and play it back.`)]);
  if (c.many) return el('section', {}, [el('h2', {}, 'More slips than expected'), el('p', { class: 'note' }, `In ${c.n} repeat reviews you marked ${c.again} Again, where about ${c.expected} would be normal. Adding less for a while leaves more room to repair them.`)]);
  return null;
}

export async function render(root) {
  const o = await api('/api/overview');
  if (!o.ayahs) { fill(root, el('div', { class: 'home' }, [el('h1', {}, 'Progress'), el('section', { class: 'next' }, [el('h2', {}, 'Nothing to show yet'), el('p', {}, 'Add a page you have revised properly, and it appears here.'), el('a', { class: 'btn primary big', href: '#/add' }, 'Add a page')])])); return; }
  const now = o.juz[o.current - 1], started = o.juz.filter(j => j.on && j.juz !== o.current).reverse(), rest = o.juz.filter(j => !j.on).reverse(), few = o.surahs.slice(0, 5);
  fill(root, el('div', { class: 'home' }, [
    el('section', { class: 'streak along' }, [star('on', now.juz), el('div', {}, [el('h1', {}, now.on === now.ayahs ? `All of juz ${now.juz}` : `${pct(now.on, now.ayahs)} of juz ${now.juz}`), el('p', {}, `${plural(o.complete, 'surah')} complete, ${plural(o.ayahs, 'ayah')} in your schedule`)]),
      el('div', { class: 'along-bar', 'aria-hidden': 'true' }, el('i', { style: `width:${100 * now.on / now.ayahs}%` }))]),
    goalLine({ offer: true }), juzBlock(now), key(), ...started.map(juzBlock), rest.length ? others(rest) : null,
    week(o), calendar(o),
    marksNote(o.check),
    el('section', {}, [el('h2', {}, 'Needs work first'), el('ul', { class: 'later' }, few.map(surahRow)),
      o.surahs.length > few.length ? el('details', { class: 'plan' }, [el('summary', {}, `All ${o.surahs.length} surahs`), el('ul', { class: 'later' }, o.surahs.slice(5).map(surahRow))]) : null]),
    el('ul', { class: 'later links' }, [el('li', {}, el('a', { href: '#/test' }, [el('b', {}, 'Test yourself'), el('span', {}, 'random places ›')])), el('li', {}, el('a', { href: '#/spots' }, [el('b', {}, 'Trouble spots'), el('span', {}, o.spots ? `${plural(o.spots, 'ayah')} ›` : 'none ›')])), el('li', {}, el('a', { href: '#/reports' }, [el('b', {}, 'How accurate the predictions are'), el('span', {}, '›')]))]),
  ]));
}
