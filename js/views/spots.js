// Ayahs that keep going wrong, practising them one at a time, and verses that get mixed up.
import { cueView } from '../mushaf.js';
import { api, el, fill, fmtDate, toast } from '../util.js';
import { ayahSheet, pickJump } from '../ayahsheet.js';
import { plural } from '../../core/streak.js';

const AT_ONCE = 5;  // ayahs in one practice
const TIMES = n => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);
const HOW = { stuck: 'got stuck', skipped: 'skipped words', jump: 'jumped to another verse' };
const crop = a => el('div', { class: 'crop' }, cueView({ kind: 'ayah', ayah: a.ayah, page: a.page }));

export const spots = { async render(root) {
  const { spots: list, mixed } = await api('/api/spots');
  const again = () => spots.render(root), oops = e => toast(e.message, 'error');
  const look = async s => { try { await ayahSheet(s.ref); if (root.isConnected) again(); } catch (e) { oops(e); } };
  const where = async s => { try { const to = await pickJump(s.ref); if (to) await api('/api/pair', { method: 'POST', body: { ref: s.ref, to } }); if (to !== null && root.isConnected) again(); } catch (e) { oops(e); } };
  const row = s => el('li', {}, [el('button', { class: 'rowlink', onclick: () => look(s) }, [el('span', { class: 'who' }, [el('b', {}, `${s.name} ${s.ref}`), el('small', {}, [...s.errors.map(e => HOW[e]), `last on ${fmtDate(s.last, { day: 'numeric', month: 'long' })}`].join(', ')), ...s.notes.map(n => el('small', { class: 'tip' }, n.text))]), el('span', {}, [s.again ? `Again ${TIMES(s.again)}` : '', s.hard ? `Hard ${TIMES(s.hard)}` : ''].filter(Boolean).join(', '))]), s.jumped ? el('button', { class: 'small', onclick: () => where(s) }, 'Say which verse you jumped to') : null]);
  fill(root, el('div', { class: 'home' }, [
    el('p', { class: 'crumbs' }, el('a', { href: '#/progress' }, '‹ Progress')), el('h1', {}, 'Trouble spots'),
    list.length ? [el('p', { class: 'lede' }, 'Ayahs that went wrong, most often first. One leaves the list after going well three times in a row.'),
      el('a', { class: 'btn primary big', href: '#/practice' }, list.length === 1 ? 'Practise it' : `Practise ${list.length > AT_ONCE ? `the worst ${AT_ONCE}` : `these ${list.length}`}`), el('p', { class: 'muted small-note' }, 'Practice isn’t graded, so it doesn’t change your schedule or your streak.'),
      el('ul', { class: 'later' }, list.slice(0, 20).map(row)), list.length > 20 ? el('p', { class: 'muted' }, `And ${list.length - 20} more.`) : null].flat()
      : el('p', { class: 'lede' }, 'Nothing is going wrong at the moment. Ayahs you mark Hard or Again show up here.'),
    el('section', {}, [el('h2', {}, 'Mixed up'), mixed.length ? el('div', { class: 'mixed' }, mixed.map(m => el('div', { class: 'note pair' }, [el('small', {}, `${m.from.ayah.name} ${m.from.ayah.ref}`), crop(m.from), el('small', {}, `where you went instead: ${m.to.ayah.name} ${m.to.ayah.ref}`), crop(m.to), ...m.notes.map(n => el('p', { class: 'tip' }, n.text)), el('button', { class: 'small', onclick: () => look({ ref: m.from.ayah.ref }) }, m.notes.length ? 'Change the note' : 'Add a note')])))
      : el('p', { class: 'muted' }, 'When you mark an ayah Again and choose “Jumped to a similar verse”, pick the verse you went to. The two then show here side by side. The second listener fills it in when it hears you go to another verse.')]),
    el('p', { class: 'muted small-note' }, 'Similar verses are suggestions, not rulings. Some come from Quran_Mutashabihat_Data by Waqar144, based on the work of Qari Idrees Al Asim.'),
  ].flat()));
} };

// One ayah at a time from memory, with the one before as the cue. Not graded. One that is missed comes round again.
function drill(root, all, { back, done }) {
  const queue = [...all]; let missed = 0;
  const top = () => el('p', { class: 'crumbs' }, [back, el('span', { class: 'muted' }, `${all.length - queue.length} of ${all.length} done`)]);
  const bar = () => el('div', { class: 'through-bar', 'aria-hidden': 'true' }, all.map((_, i) => el('i', { class: i < all.length - queue.length ? 'on' : '' })));
  function ask() {
    const s = queue[0];
    if (!s) { fill(root, el('div', { class: 'home' }, [top(), bar(), done(missed)])); return; }
    const answer = el('div'), show = el('button', { class: 'btn primary big', onclick: reveal }, 'Show it');
    function reveal() {
      const next = ok => { queue.shift(); if (!ok) { missed++; queue.splice(Math.min(2, queue.length), 0, s); } ask(); };
      fill(answer, crop(s.crop), ...s.notes.map(n => el('p', { class: 'note tip' }, n.text)), el('div', { class: 'two' }, [el('button', { class: 'big', onclick: () => next(false) }, 'Not yet'), el('button', { class: 'btn primary big', onclick: () => next(true) }, 'Got it')]));
      show.remove(); answer.querySelector('.primary').focus({ preventScroll: true });
    }
    fill(root, el('div', { class: 'home' }, [top(), bar(), el('h1', { class: 'ask' }, s.cue.kind === 'surah' ? `Recite the first ayah of ${s.cue.name}` : 'Recite the ayah after this one'),
      s.cue.kind === 'surah' ? null : el('div', { class: 'cue-box' }, [cueView(s.cue), el('div', { class: 'muted' }, `${s.cue.ayah.name} ${s.cue.ayah.ref}`)]), show, answer]));
  }
  ask();
}

export const practice = { async render(root) {
  const { spots: list } = await api('/api/spots'), all = list.slice(0, AT_ONCE);
  drill(root, all, { back: el('a', { href: '#/spots' }, '‹ Trouble spots'), done: missed => el('section', { class: 'next' }, [el('h2', {}, all.length ? `${plural(all.length, 'ayah')} practised` : 'Nothing to practise'),
    el('p', {}, !all.length ? 'Ayahs you mark Hard or Again show up here.' : missed ? `${plural(missed, 'miss', 'misses')} on the way. They come up in your passages when they are due.` : 'All of them the first time.'),
    el('a', { class: 'btn primary big', href: '#/today' }, 'Back to Today'), all.length ? el('button', { class: 'big', onclick: () => practice.render(root) }, 'Go through them again') : null]) });
} };

// Straight after a passage: each ayah marked Again, said right once from memory.
export const repair = { async render(root, pid) {
  const [{ slips }, f] = await Promise.all([api(`/api/passages/${encodeURIComponent(pid)}/slips`), api(`/api/passages/${encodeURIComponent(pid)}/finish`)]), many = slips.length > 1;
  drill(root, slips, { back: el('span', {}, 'Put it right'), done: missed => el('section', { class: 'next' }, [el('h2', {}, !slips.length ? 'Nothing went wrong here' : many ? `${slips.length} slips put right` : 'Slip put right'),
    el('p', {}, !slips.length ? 'Ayahs you mark Again show up here.' : `${missed ? 'It took more than one try, and that helps. ' : ''}${many ? 'They still come' : 'It still comes'} back tomorrow, to make sure.`),
    el('a', { class: 'btn primary big', href: f.next ? `#/review/${f.next}` : '#/today' }, f.next ? 'Next passage' : 'Back to Today'), f.next ? el('a', { class: 'quiet-link', href: '#/today' }, 'That’s enough for today') : null]) });
} };
