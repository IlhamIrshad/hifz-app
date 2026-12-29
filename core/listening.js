// Turns what the second listener heard into places worth listening to again. It only ever suggests: grading stays with
// the person. Everything here works on plain data, so it can be tested without sound.
import { leaps, stays } from './leaps.js';
export const PAUSE_SECONDS = 4;    // a silence this long inside a passage counts as a hesitation
export const SURE_ENOUGH = 0.9;    // the engine's own "uncertain" findings are kept from here up; most of them are real
export const TOOK_BACK = 0.95;     // the same for ones it took back later: a slip put right, or a jump that found its way home
const BEFORE = 4;                  // seconds to start playing ahead of the place
const LAG = 0.3;                   // start an ayah this many seconds before the engine first places someone in it
const FRAME = 0.02, QUIET = 0.12;  // seconds per frame; quieter than this share of a normal voice is silence
const WHY = { skipped_passage: 'missing', omitted_word: 'word-missing', wrong_word: 'different', added_word: 'extra' };
const RANK = ['jumped', 'missing', 'different', 'word-missing', 'extra', 'corrected', 'pause'];
export const WORDS = { jumped: 'you may have jumped', missing: 'may be missing', 'word-missing': 'a word may be missing', different: 'a word sounded different', extra: 'an extra word or a repeat', corrected: 'you may have corrected yourself', pause: 'a long pause' };

// How loud the sound is, frame by frame, however it arrives: in one piece or a little at a time.
export function loudness(rate) {
  const n = Math.round(FRAME * rate), out = []; let e = 0, k = 0;
  return { push(sound) { for (let i = 0; i < sound.length; i++) { e += sound[i] * sound[i]; if (++k === n) { out.push(Math.sqrt(e / n)); e = 0; k = 0; } } }, frames: () => Float32Array.from(out) };
}
// Silences of at least `least` seconds between two stretches of voice: [{from, to}] in seconds.
export function silences(sound, rate, least = PAUSE_SECONDS) { const l = loudness(rate); l.push(sound); return quietSpells(l.frames(), least); }
export function quietSpells(loud, least = PAUSE_SECONDS) {
  const sorted = Float32Array.from(loud).sort(), voice = sorted[Math.floor(sorted.length * 0.8)] || 0, hiss = sorted[Math.floor(sorted.length * 0.05)] || 0, limit = Math.max(voice * QUIET, Math.min(hiss * 2, voice * 0.4));
  const out = []; let last = -1;  // the last frame with a voice in it
  for (let f = 0; f < loud.length; f++) {
    if (loud[f] <= limit || !(loud[f + 1] > limit)) continue;  // a click lasts one frame, a voice longer
    if (last >= 0 && (f - last) * FRAME >= least) out.push({ from: (last + 1) * FRAME, to: f * FRAME });
    last = f + 1;
  }
  return out;
}

// How far someone has got, a step at a time: whether they have reached the end of the passage, and what they recited in full
// after it. An ayah counts once its last word was heard, or the one after it was begun; none may be missing in between.
export function progress(end) {
  const begun = new Set(), full = new Set(); let done = false, far = 0;
  return {
    step(id, word, of) { begun.add(id); far = Math.max(far, id); if (of && word >= of) full.add(id); if ((id === end && full.has(end)) || (id === end + 1 && begun.has(end))) done = true; },
    get done() { return done; },
    get past() { let last = null; if (done) for (let id = end + 1; id <= far && begun.has(id); id++) if (full.has(id) || begun.has(id + 1)) last = id; else break; return last; },
  };
}

// events: what the engine reported, in order. idOf(ref) gives an ayah's number. Returns the places, in the order recited,
// and how far the listener managed to follow.
// `end`: where the passage itself ends, when someone may recite on past it, up to `to`. lines, alike, surah: see leaps.js.
export const heardWords = (events, at) => events.filter(e => e.type === 'position' && e.state === 'locked' && e.observed[0]).map(({ timeMs, observed: [o] }) => ({ id: at(o.word), word: o.word.word, of: o.word.of, t: timeMs / 1000, fit: o.fit, since: o.since ? { id: at(o.since) } : null }));
export function placesToCheck(events, { from, to, end = to, idOf, pauses = [], lines = null, alike, surah }) {
  const inside = id => id >= from && id <= to, at = w => idOf(`${w.surah}:${w.ayah}`);
  const words = heardWords(events, at), heard = words.filter(h => inside(h.id));
  const walk = progress(end); for (const w of words) walk.step(w.id, w.word, w.of);
  const limit = walk.past ?? end;  // as far as they were reciting this passage
  const findings = new Map();
  for (const e of events) if (e.type === 'checker' && WHY[e.errorClass]) { const had = findings.get(e.id); findings.set(e.id, { ...e, began: had?.began ?? e.timeMs / 1000, sure: Math.max(had?.sure ?? 0, e.confidence) }); }
  const best = new Map(), add = (id, why, t) => {
    const had = best.get(id);
    if (!had) best.set(id, { id, why, at: Math.max(0, t - BEFORE) });
    else { had.at = Math.min(had.at, Math.max(0, t - BEFORE)); if (RANK.indexOf(why) < RANK.indexOf(had.why)) had.why = why; }
  };
  const leapt = lines ? leaps(words, { from, to: limit, lines, alike, surah, pauses }) : [], firm = lines ? stays(words).filter(s => s.sure) : [];
  // After a jump the engine may blame ayahs that were long done. Unless they were said again, those findings are about the jump.
  const blamed = (id, t) => leapt.some(l => t > l.t && id < l.id && !firm.some(s => s.id === id && s.t > l.t && s.t <= t));
  for (const e of findings.values()) {
    const id = at(e.location);
    if (!inside(id) || blamed(id, e.began)) continue;
    if (e.state === 'confirmed' || (e.state === 'uncertain' && e.sure >= SURE_ENOUGH)) add(id, WHY[e.errorClass], e.began);
    // the basmala before a surah is heard as extra words and taken back every time, so first ayahs are left out here
    else if (e.state === 'resolved' && e.sure >= TOOK_BACK && e.location.ayah > 1) add(id, 'corrected', e.began);
  }
  if (heard.length) for (const p of pauses) {  // getting stuck counts on the ayah that comes after the silence
    const next = heard.find(h => h.t >= p.to);
    if (next && heard[0].t < p.from) add(next.id, 'pause', p.from);
  }
  // Leaving for another verse outweighs what else was found there: the other findings mostly follow from it.
  for (const l of leapt) { add(l.id, 'jumped', l.t); Object.assign(best.get(l.id), { to: l.to, back: l.back, left: l.left, close: l.close }); }
  const most = list => { const ids = list.map(h => h.id).filter(id => id >= from && id <= limit); return ids.length ? Math.max(...ids) : null; }, reached = most(firm) ?? most(heard), timeline = [];
  for (const h of heard) if (timeline.at(-1)?.[1] !== h.id) timeline.push([Math.round(Math.max(0, h.t - LAG) * 10) / 10, h.id]);  // which ayah is being recited when
  if (timeline[0]?.[1] === from) timeline[0][0] = 0;
  return { done: walk.done, past: walk.past, timeline, places: [...best.values()].sort((a, b) => a.at - b.at || a.id - b.id), followed: new Set(heard.map(h => h.id).filter(id => id <= limit)).size, left: leapt.reduce((n, l) => n + l.left, 0), of: Math.max(end, reached || 0) - from + 1, reached };
}

const SECONDS_A_PAGE = 90;  // only to open the likeliest page first; swiping does the rest

// The page someone has probably reached: by the clock while recording, and never before the last ayah they looked at.
export function likelyPage(pages, seconds, last = null) {
  const wide = p => p.ayahs.filter(a => a.in_passage).reduce((n, a) => n + a.rects.reduce((w, r) => w + r[2], 0), 0) / p.width, full = Math.max(...pages.map(wide)) || 1;
  const from = last === null ? 0 : Math.max(0, pages.findIndex(p => p.ayahs.some(a => a.id === last)));
  let left = (seconds || 0) / SECONDS_A_PAGE, at = 0;
  while (at < pages.length - 1 && left > wide(pages[at]) / full) left -= wide(pages[at++]) / full;
  return Math.max(from, at);
}
