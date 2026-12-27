// Ayahs that keep going wrong, practising them one at a time, and verses that get mixed up.
import { cueView } from '../mushaf.js';
import { api, el, fill, fmtDate } from '../util.js';
import { plural } from '../../core/streak.js';

const AT_ONCE = 5;  // ayahs in one practice
const TIMES = n => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);
const HOW = { stuck: 'got stuck', skipped: 'skipped words', jump: 'jumped to another verse' };
const crop = a => el('div', { class: 'crop' }, cueView({ kind: 'ayah', ayah: a.ayah, page: a.page }));

export const spots = { async render(root) {
  const { spots: list, mixed } = await api('/api/spots');
  const row = s => el('li', {}, el('a', { href: `#/page/${s.page}` }, [el('span', { class: 'who' }, [el('b', {}, `${s.name} ${s.ref}`), el('small', {}, [...s.errors.map(e => HOW[e]), `last on ${fmtDate(s.last, { day: 'numeric', month: 'long' })}`].join(', '))]), el('span', {}, [s.again ? `Again ${TIMES(s.again)}` : '', s.hard ? `Hard ${TIMES(s.hard)}` : ''].filter(Boolean).join(', '))]));
  fill(root, el('div', { class: 'home' }, [
    el('p', { class: 'crumbs' }, el('a', { href: '#/progress' }, '‹ Progress')), el('h1', {}, 'Trouble spots'),
    list.length ? [el('p', { class: 'lede' }, 'Ayahs that went wrong, most often first. One leaves the list after going well three times in a row.'),
      el('a', { class: 'btn primary big', href: '#/practice' }, list.length === 1 ? 'Practise it' : `Practise ${list.length > AT_ONCE ? `the worst ${AT_ONCE}` : `these ${list.length}`}`), el('p', { class: 'muted small-note' }, 'Practice isn’t graded, so it doesn’t change your schedule or your streak.'),
      el('ul', { class: 'later' }, list.slice(0, 20).map(row)), list.length > 20 ? el('p', { class: 'muted' }, `And ${list.length - 20} more.`) : null].flat()
      : el('p', { class: 'lede' }, 'Nothing is going wrong at the moment. Ayahs you mark Hard or Again show up here.'),
    el('section', {}, [el('h2', {}, 'Mixed up'), mixed.length ? el('div', { class: 'mixed' }, mixed.map(m => el('div', { class: 'note pair' }, [el('small', {}, `${m.from.ayah.name} ${m.from.ayah.ref}`), crop(m.from), el('small', {}, `where you went instead: ${m.to.ayah.name} ${m.to.ayah.ref}`), crop(m.to)])))
      : el('p', { class: 'muted' }, 'When you mark an ayah Again and choose “Jumped to a similar verse”, fill in the verse you jumped to. The two then show here side by side.')]),
  ].flat()));
} };

export const practice = { async render(root) {
  const { spots: list } = await api('/api/spots'), all = list.slice(0, AT_ONCE), queue = [...all]; let missed = 0;
  const top = () => el('p', { class: 'crumbs' }, [el('a', { href: '#/spots' }, '‹ Trouble spots'), el('span', { class: 'muted' }, `${all.length - queue.length} of ${all.length} done`)]);
  const bar = () => el('div', { class: 'through-bar', 'aria-hidden': 'true' }, all.map((_, i) => el('i', { class: i < all.length - queue.length ? 'on' : '' })));
  function ask() {
    const s = queue[0];
    if (!s) return end();
    const answer = el('div'), show = el('button', { class: 'btn primary big', onclick: reveal }, 'Show it');
    function reveal() {
      const next = ok => { queue.shift(); if (!ok) { missed++; queue.splice(Math.min(2, queue.length), 0, s); } ask(); };
      fill(answer, crop(s.crop), el('div', { class: 'two' }, [el('button', { class: 'big', onclick: () => next(false) }, 'Not yet'), el('button', { class: 'btn primary big', onclick: () => next(true) }, 'Got it')]));
      show.remove(); answer.querySelector('.primary').focus({ preventScroll: true });
    }
    fill(root, el('div', { class: 'home' }, [top(), bar(), el('h1', { class: 'ask' }, s.cue.kind === 'surah' ? `Recite the first ayah of ${s.cue.name}` : 'Recite the ayah after this one'),
      s.cue.kind === 'surah' ? null : el('div', { class: 'cue-box' }, [cueView(s.cue), el('div', { class: 'muted' }, `${s.cue.ayah.name} ${s.cue.ayah.ref}`)]), show, answer]));
  }
  function end() {
    fill(root, el('div', { class: 'home' }, [top(), bar(), el('section', { class: 'next' }, [el('h2', {}, all.length ? `${plural(all.length, 'ayah')} practised` : 'Nothing to practise'),
      el('p', {}, !all.length ? 'Ayahs you mark Hard or Again show up here.' : missed ? `${plural(missed, 'miss', 'misses')} on the way. They come up in your passages when they are due.` : 'All of them the first time.'),
      el('a', { class: 'btn primary big', href: '#/today' }, 'Back to Today'), all.length ? el('button', { class: 'big', onclick: () => practice.render(root) }, 'Go through them again') : null])]));
  }
  ask();
} };
