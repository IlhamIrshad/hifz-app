// On the checking screen, once a recitation was recorded: where the second listener suggests listening again. It never
// marks anything itself.
import { WORDS } from '../core/listening.js';
import { cueView } from './mushaf.js';
import { device } from './device.js';
import { MEGABYTES, canListen, countListener, forgetHeard, getListener, heardBefore, keepFine, keepTold, listenTo, listener, onListener, stopListening } from './listener.js';
import { api, el, fill, toast } from './util.js';

const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const GRADES = [['good', 'It was fine'], ['hard', 'Hard'], ['again', 'Again']];
const lasted = s => (s < 90 ? `${Math.max(1, Math.round(s))} seconds` : `${Math.round(s / 60)} minutes`);

// ways: { gradable: Set of ids, gradeOf(id), mark(id, grade, { jump, error }), play(seconds), heard(result, jumps) }
export async function placesBox({ pid, span, from, to, end: last = to }, ways) {
  if (!canListen()) return null;
  if (!listener.counted) await countListener();
  if (listener.have && !listener.on) return null;
  const box = el('section', { class: 'places', 'aria-label': 'Places to check' }), idOf = ref => device.api.mushaf.resolve(ref), decided = new Set();
  let result = null, crops = new Map(), setUp = false;

  function offer() {
    const bar = el('progress', { max: 100, value: 0, 'aria-label': 'Downloading' }), go = el('button', { onclick: () => { setUp = true; getListener(); } }, `Set it up (${MEGABYTES} MB)`);
    const draw = () => {
      if (listener.have) { stop(); listen(); return; }
      const total = MEGABYTES * 1e6; bar.value = Math.min(100, 100 * listener.got / total);
      fill(box, el('h2', {}, 'A second listener'), el('p', {}, 'Hifz can listen to your recording on this phone and point out places to check. You still decide every grade.'),
        listener.problem ? el('p', { class: 'notice block' }, listener.problem) : null,
        listener.busy ? [bar, el('p', { class: 'muted small-note' }, `${Math.round(listener.got / 1e6)} of ${MEGABYTES} MB. Keep Hifz open.`)] : [go, el('p', { class: 'muted small-note' }, 'One download, best on Wi-Fi. Your recordings never leave this phone.')]);
    };
    let last = 0; const stop = onListener(() => { if (setUp && !box.isConnected) { stop(); return; } if (listener.busy && !listener.problem && Date.now() - last < 200) return; last = Date.now(); draw(); });
    draw();
  }

  async function listen({ again = false } = {}) {
    try {
      const had = await heardBefore(pid, span);
      if (had?.ready) { result = had; await ready(); return; }
      if (had?.crashed && !again) {
        fill(box, el('h2', {}, 'Places to check'), el('p', { class: 'notice block' }, 'Hifz closed last time while listening to this recording, probably because the phone ran out of memory. Close other apps before you try again.'), el('button', { onclick: () => listen({ again: true }) }, 'Try again'));
        return;
      }
      const bar = el('progress', { max: 100, value: 0, 'aria-label': 'Listening' });
      fill(box, el('h2', {}, 'Listening to your recording…'), bar, el('p', { class: 'muted small-note' }, 'You can start checking it yourself meanwhile.'));
      result = await listenTo({ pid, span, from, to, end: last, idOf }, done => { bar.value = 100 * done; });
      await ready();
    } catch (e) { fill(box, el('h2', {}, 'Places to check'), el('p', { class: 'muted' }, e.message), el('button', { onclick: () => listen({ again: true }) }, 'Try again')); }
  }
  const refOf = id => device.api.mushaf.ref(id), named = id => `${device.api.mushaf.name(id)} ${refOf(id)}`;
  async function ready() {
    result.places = result.places.filter(p => ways.gradable.has(p.id));
    for (const id of result.fine || []) decided.add(id);
    if (result.places.length) { const ids = [...new Set(result.places.flatMap(p => (p.to ? [p.id, p.to] : [p.id])))]; crops = new Map((await api(`/api/crops?refs=${ids.map(refOf).join(',')}`)).map((c, i) => [ids[i], c])); }
    ways.heard?.(result, new Map(result.places.filter(p => p.to).map(p => [p.id, refOf(p.to)]))); if (!result.told) { result.told = true; await keepTold(pid).catch(() => {}); }
    draw();
  }

  function place(p) {
    const c = crops.get(p.id), a = c.ayah, grade = ways.gradeOf(p.id), done = grade !== 'good' || decided.has(p.id), ref = `${a.surah}:${a.ayah}`;
    const keep = () => { keepFine(pid, [...decided]).catch(() => {}); draw(); }, choose = g => { decided.add(p.id); ways.mark(p.id, g, g === 'again' && p.to ? { jump: refOf(p.to) } : {}); keep(); };
    // left out by a jump, and never recited: each of them would otherwise count as Good
    const missed = p.left > 1 ? Array.from({ length: p.left }, (_, i) => p.id + i).filter(id => ways.gradable.has(id)) : [], all = () => { choose('again'); for (const id of missed.slice(1)) { decided.add(id); ways.mark(id, 'again', { error: 'skipped' }); } keep(); };
    if (done) return el('li', { class: 'done' }, [el('span', {}, [el('b', {}, ref), ` ${GRADES.find(g => g[0] === grade)[1].replace('It was fine', 'Good')}${p.to && grade !== 'good' ? `, jumped to ${refOf(p.to)}` : ''}`]), el('button', { class: 'small', onclick: () => { decided.delete(p.id); ways.mark(p.id, 'good'); keep(); } }, 'Change')]);
    return el('li', {}, [
      el('div', { class: 'place-top' }, [el('b', {}, `${a.name} ${ref}`), el('span', {}, p.to ? `you may have jumped to ${refOf(p.to)}` : WORDS[p.why])]),
      el('div', { class: 'crop' }, cueView({ kind: 'ayah', ayah: a, page: c.page })),
      ...(p.to ? [el('p', { class: 'went' }, [`I heard you go to ${named(p.to)} instead${p.back ? ', then come back' : ''}${p.close === 'they' ? '. The two are alike' : p.close ? `. ${refOf(p.id - 1)} and ${refOf(p.to - 1)}, just before them, are alike` : ''}:`]), el('div', { class: 'crop other' }, cueView({ kind: 'ayah', ayah: crops.get(p.to).ayah, page: crops.get(p.to).page }))] : []),
      missed.length > 1 ? el('p', { class: 'went' }, [`That left out ${missed.length} ayahs, ${refOf(missed[0])} to ${refOf(missed.at(-1))}. `, el('button', { class: 'small', onclick: all }, `Mark all ${missed.length} Again`)]) : null,
      el('div', { class: 'place-acts' }, [el('button', { class: 'primary', 'aria-label': `Play from ${clock(p.at)}`, onclick: () => ways.play(p.at) }, `▶ ${clock(p.at)}`), ...GRADES.map(([g, t]) => el('button', { onclick: () => choose(g) }, t))]),
    ]);
  }
  function draw() {
    if (!result) return;
    const n = result.places.length, left = result.places.filter(p => ways.gradeOf(p.id) === 'good' && !decided.has(p.id)).length, ends = idOf(`${last.surah}:${last.ayah}`), more = result.past > (ways.recited || ends) ? result.past : null, end = result.reached && result.reached < ends ? device.api.mushaf.ref(result.reached) : null;
    const lost = result.reached && result.followed + (result.left || 0) < 0.8 * (result.reached - idOf(`${from.surah}:${from.ayah}`) + 1);  // too much of it went by unheard to say that the rest was fine
    const title = !result.reached ? 'I couldn’t follow this recording' : lost && !n ? `I could only follow ${result.followed} of ${result.of} ayahs` : !n ? 'Nothing stood out' : left ? `${left} place${left === 1 ? '' : 's'} to check` : 'All places checked';
    fill(box, el('h2', {}, title),
      lost && !n ? null : el('p', { class: 'muted' }, !result.reached ? 'It may be too quiet, or not this passage. Play it and check it yourself.' : n ? 'These may be fine, and it can miss slips too, so still play the rest.' : 'It can miss slips, so still play it and follow the page.'),
      lost ? el('p', { class: 'notice' }, [n ? `It could only follow ${result.followed} of ${result.of} ayahs. ` : '', 'That happens with quick recitation, or when the sound cuts out, so it will have missed slips. ', el('a', { href: '#/sound' }, 'Do a sound check')]) : null,
      end && !lost && ways.stopAt ? el('p', { class: 'notice' }, [`The recording seems to stop around ${end}, before the end of the passage. `, ways.stopAt ? el('button', { class: 'small', onclick: () => { ways.stopAt(result.reached); ways.stopAt = null; draw(); } }, `I stopped at ${end}`) : null]) : null,
      more && ways.goTo ? el('p', { class: 'notice' }, [`You recited on to ${device.api.mushaf.ref(more)}, past the end of the passage. `, el('button', { class: 'small', onclick: () => ways.goTo(more) }, 'Grade that too')]) : null,
      n ? el('ul', {}, result.places.map(place)) : null,
      el('p', { class: 'muted small-note' }, `Listened to ${lasted(result.seconds)} of recitation${result.live ? ' as you recited' : ` in ${lasted(result.took)}`}. This is a computer’s guess, not a teacher.`));
  }

  if (listener.have) listen(); else offer();
  return { box, refresh: draw,
    // Once the passage is submitted: how well the suggestions did, for judging the listener later. No sound, no words.
    async submitted(marks) {
      stopListening(pid);
      if (result?.reached) {
        const wrong = id => marks[id] && marks[id].grade !== 'good', places = result.places.map(p => p.id), went = result.places.filter(p => p.to);
        // A jump put right at once is graded Hard, which has no room for the verse, but the two were still mixed up.
        for (const p of went) if (marks[p.id]?.grade === 'hard') await api('/api/pair', { method: 'POST', body: { ref: refOf(p.id), to: refOf(p.to) } }).catch(() => {});
        await api(`/api/passages/${pid}/heard`, { method: 'POST', body: { seconds: result.seconds, took: result.took, followed: result.followed, of: result.of, places: places.length, slips: places.filter(wrong).length, fine: places.filter(id => !wrong(id) && decided.has(id)).length, missed: [...ways.gradable].filter(id => wrong(id) && !places.includes(id)).length, filtered: ways.filtered ? 1 : 0, jumps: went.length, jumped: went.filter(p => marks[p.id]?.jump === refOf(p.to)).length } }).catch(() => {});
      }
      await forgetHeard(pid).catch(() => {});
    } };
}
