// Did someone leave their place for another verse, and which one? The second listener follows a reciter anywhere in the
// Qur'an, and says from which word on its present match runs, so a leap shows as a match that starts somewhere else.
// It is only ever a suggestion: a word or two can fit the wrong ayah for a moment, an ayah can go by unheard, and people
// also go back on purpose. So a leap needs words that really fit, too little time for what lies between, and, for going
// back within a surah, a likeness between the verses.
export const FITS = 0.25;      // the engine gives words that don't fit the ayah less confidence than this
export const ALIKE = 60;       // from here up, the table of similar verses counts two as alike (hundredths)
const HEARD = 0.6;             // ayahs went by unheard when at least this share of the time they need was there for them
const PACE = 8, TAIL = 2;      // seconds a line, and after an ayah's last word was begun, until this person's own are known

// words: [{id, word, of, t, fit, since}] in the order heard; `since` is where the match they belong to starts: {id}.
// Joined into stays in one ayah: {id, first, far, last, of, t, until, since, lost, sure}.
export function stays(words) {
  const out = [];
  for (const w of words) {
    const s = out.at(-1), same = s?.id === w.id;
    if (w.fit !== undefined && w.fit !== null && w.fit < FITS) { if (same) s.lost = true; continue; }  // it stopped fitting here
    if (same) { s.lost = false; s.seen.add(w.word); s.first = Math.min(s.first, w.word); s.last = w.word; s.far = Math.max(s.far, w.word); s.until = w.t; s.since ||= w.since; }
    else out.push({ id: w.id, first: w.word, last: w.word, far: w.word, of: w.of || null, t: w.t, until: w.t, since: w.since || null, lost: false, seen: new Set([w.word]) });
  }
  // One word on its own may be chance, unless it closes an ayah and the next one follows.
  return out.map(({ seen, ...s }, i) => ({ ...s, sure: seen.size >= 2 || s.of === 1 || (s.last === s.of && out[i + 1]?.id === s.id + 1) }));
}

// lines(id): how long an ayah is. alike(a, b): how similar, in hundredths. surah(id). pauses: [{from, to}] in seconds.
// Returns [{id, to, t, back, left, close}]: the ayah that was due, the verse they went to instead, when they left,
// whether they came back, how many ayahs they never recited because of it, and what is alike:
// 'they' are, or the ayahs 'before' them, or nothing.
export function leaps(words, { from, to, lines, alike = () => 0, surah = () => 0, pauses = [] }) {
  const all = stays(words), sure = all.filter(s => s.sure), found = [], heard = new Set(sure.map(s => s.id));
  const paces = [], tails = [], middle = (list, else_) => (list.length >= 3 ? list.sort((a, b) => a - b)[list.length >> 1] : else_);  // this person's own: seconds a line, and from the last word to the next ayah
  for (let i = 1; i < sure.length; i++) { const [p, s] = [sure[i - 1], sure[i]]; if (s.id === p.id + 1 && s.first === 1 && p.first === 1) { paces.push((s.t - p.t) / lines(p.id)); if (p.far === p.of) tails.push(s.t - p.until); } }
  const pace = middle(paces, PACE), tail = middle(tails, TAIL), time = (a, b = a) => { let n = 0; for (let id = a; id <= b; id++) n += lines(id); return n * pace; }, silent = (a, b) => pauses.reduce((n, p) => n + Math.max(0, Math.min(b, p.to) - Math.max(a, p.from)), 0);
  const like = (x, y) => Math.max(alike(x, y), surah(x - 1) === surah(x) && surah(y - 1) === surah(y) ? alike(x - 1, y - 1) : 0);  // alike themselves, or following two that are
  let was = null, away = null;
  for (const s of sure) {
    const p = was; was = s;
    if (!p || p.id === s.id) continue;
    if (away && s.id >= away.id - 3 && s.id <= away.id + 1 && !(s.id === p.id + 1 && s.id > away.to)) { away.back = true; away = null; continue; }  // home again
    const next = all.find(x => x.id === p.id + 1 && x.t > p.until && x.t < s.t), cut = !next && p.of && p.far <= p.of - (p.lost ? 1 : 2), due = cut ? p.id : p.id + 1, done = next ? next.t : p.until + tail, begun = s.t - time(s.id) * (s.first - 1) / (s.of || 4), spare = begun - done - silent(done, begun);
    // Where they landed: the start of the match, as far back as there was time for.
    let y = s.id; if (s.since && s.since.id < y && surah(s.since.id) === surah(y)) { y = s.since.id; if (p.id < s.id) y = Math.max(y, due); while (y < s.id && spare < HEARD * time(y, s.id - 1)) y++; }
    if (due < from || due > to) continue;
    if (s.id > p.id && s.since && s.since.id <= p.id) continue;  // still the same match: words that didn't fit in between are only unclear sound
    if (y === p.id + 1) {  // on to the next ayah, but in the middle of it, with no time for the rest of this one: the two were run together
      if (cut && s.id === y && s.first >= 3 && s.first >= p.far && s.t - p.until < HEARD * time(p.id) * (p.of - p.far) / p.of) found.push(away = { id: due, to: y, t: p.t, back: false });
      continue;
    }
    // Going over in the middle of an ayah, or going back: the last words heard before that may have been the verse just before.
    if ((cut || y <= p.id) && y - 1 !== due && like(due, y) < ALIKE && surah(y - 1) === surah(y) && like(due, y - 1) >= ALIKE) y--;
    if (y > due) {
      if (surah(y) === surah(due) && spare - time(y, s.id - 1) >= HEARD * time(due, y - 1)) continue;  // enough time went by for what lies between: it was only not heard
    } else if (surah(y) === surah(due) && (y >= due - 1 || like(due, y) < ALIKE)) continue;  // going back to try again, or saying the last ayah once more
    found.push(away = { id: due, to: y, t: p.until, back: false });
  }
  return found.filter((f, i) => found.findIndex(g => g.id === f.id && g.to === f.to) === i).map(f => {
    let left = 0; if (!f.back && f.to > f.id) for (let id = f.id; id < Math.min(f.to, to + 1); id++) if (!heard.has(id)) left++;
    return { ...f, left, close: alike(f.id, f.to) >= ALIKE ? 'they' : like(f.id, f.to) >= ALIKE ? 'before' : null };
  });
}
