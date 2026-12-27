// What Progress shows, worked out from the shared history: how far along each juz is, how strong each page is, the days
// revised, and the ayahs that keep going wrong.
import { toDay, toIso } from './days.js';
import { AGAIN, GOOD, HARD } from './fsrs.js';
import { juzes, streak } from './streak.js';

// Due now, or else strong once it is nearer to certain than to the target it was scheduled for.
const judge = (st, r, due) => (due ? 'due' : r >= (1 + st.cfg.desired_retention) / 2 ? 'strong' : 'holding');

function strengths(st, day) {
  const d = toDay(day);
  return id => (st.snap.scheduled[id - 1] ? st.sched.recall(st.snap.s[id - 1], d - st.snap.last[id - 1]) : null);
}
// A stretch of ayahs: how much is in the schedule, its average strength by length, and how many are due.
function stretch(st, mushaf, recall, d, a, b) {
  let on = 0, lines = 0, sum = 0, due = 0;
  for (let id = a; id <= b; id++) if (st.scheduled[id - 1]) { const l = mushaf.lengths[id - 1]; on++; lines += l; sum += recall(id) * l; if (st.snap.due[id - 1] <= d) due++; }
  return { ayahs: b - a + 1, on, due, r: on ? sum / lines : null, state: on ? judge(st, sum / lines, due) : null };
}

export function overview(st, mushaf, day) {
  const d = toDay(day), recall = strengths(st, day), look = (a, b) => stretch(st, mushaf, recall, d, a, b);
  const surahs = mushaf.surahs.map(s => ({ id: s.id, name: s.name, first: s.first_ayah, ...look(s.first_ayah, s.first_ayah + s.ayahs - 1) }));
  const juz = juzes(mushaf).map(([n, a, b]) => {
    const pages = [];
    for (let p = mushaf.page[a - 1]; p <= mushaf.page[b - 1]; p++) { const [x, y] = mushaf.span.get(p); if (x >= a) pages.push({ page: p, ...look(x, y) }); }
    const mine = surahs.filter(s => s.first >= a && s.first <= b);
    return { juz: n, ...look(a, b), pages, surahs: mine.length, complete: mine.filter(s => s.on === s.ayahs).length };
  });
  // the juz last added to, or the fullest one
  const adds = [...st.passages.values()].filter(p => p.kind === 'add' && p.status === 'submitted'), last = adds.at(-1);
  const current = (last && juz.find(j => { const [, a, b] = juzes(mushaf)[j.juz - 1]; return a <= last.end && last.end <= b && j.on; })) || [...juz].sort((x, y) => y.on / y.ayahs - x.on / x.ayahs)[0];
  return {
    date: day, current: current.on ? current.juz : null, juz, complete: surahs.filter(s => s.on === s.ayahs).length,
    ayahs: st.scheduled.reduce((x, y) => x + y, 0), surahs: surahs.filter(s => s.on).sort((x, y) => (y.state === 'due') - (x.state === 'due') || x.r - y.r),
    ...calendar(st, mushaf, day), check: marksCheck(st), spots: troubleSpots(st).length,
  };
}

function calendar(st, mushaf, day) {
  const days = {}, at = iso => (days[iso] ||= { pages: 0, passages: 0, found: 0, repaired: 0, hard: 0 });
  for (const [id, h] of st.history) h.forEach((r, i) => {
    const x = at(toIso(r.day));
    x.pages += mushaf.lengths[id - 1] / st.cfg.lines_per_page;
    if (r.rating === AGAIN) x.found++; else if (i && h[i - 1].rating === AGAIN) x.repaired++;
    if (r.rating === HARD) x.hard++;
  });
  for (const [d, ids] of st.practised) at(toIso(d)).passages = ids.size;
  for (const x of Object.values(days)) x.pages = Math.round(x.pages * 100) / 100;
  const { marks } = streak(st, day), monday = toDay(day) - (new Date(toDay(day) * 864e5).getUTCDay() + 6) % 7;
  const week = from => { const w = { pages: 0, found: 0, repaired: 0, days: 0 }; for (let k = 0; k < 7; k++) { const x = days[toIso(from + k)]; if (!x) continue; w.days++; for (const f of ['pages', 'found', 'repaired']) w[f] += x[f]; } return w; };
  return { days, marks, first_day: Object.keys(days).sort()[0] || null, week: week(monday), last_week: week(monday - 7), full_day: st.cfg.daily_budget_pages / 2 };
}

// Are there far fewer slips than the memory model expects? Anything left unmarked counts as Good, so that can mean
// slips went by unnoticed. Only said when there is enough to go on.
export function marksCheck(st) {
  const used = st.reviews.filter(r => r.predicted !== null && r.elapsed >= 1), expected = used.reduce((t, r) => t + 1 - r.predicted, 0);
  const again = used.filter(r => r.rating === AGAIN).length, spread = Math.sqrt(used.reduce((t, r) => t + r.predicted * (1 - r.predicted), 0));
  return { n: used.length, again, hard: used.filter(r => r.rating === HARD).length, expected: Math.round(expected), few: used.length >= 50 && expected - again > 2 * spread, many: used.length >= 50 && again - expected > 2 * spread };
}

const CLEAN = 3;  // an ayah leaves the list once it has gone well this many times in a row
// Ayahs that keep going wrong, worst first.
export function troubleSpots(st) {
  const out = [];
  for (const [id, h] of st.history) {
    if (!st.scheduled[id - 1]) continue;
    const again = h.filter(r => r.rating === AGAIN).length, hard = h.filter(r => r.rating === HARD).length;
    if (!again && !hard) continue;
    let clean = 0; for (let i = h.length - 1; i >= 0 && h[i].rating === GOOD; i--) clean++;
    if (clean >= CLEAN) continue;
    const wrong = h.filter(r => r.rating !== GOOD);
    out.push({ id, again, hard, clean, last: toIso(wrong.at(-1).day), jumps: [...new Set(h.map(r => r.jump).filter(Boolean))], errors: [...new Set(h.map(r => r.error).filter(Boolean))] });
  }
  return out.sort((a, b) => b.again * 2 + b.hard - (a.again * 2 + a.hard) || (a.last < b.last ? 1 : a.last > b.last ? -1 : 0) || a.id - b.id);
}

// Pairs of verses that get mixed up, most often first: where the mistake was, and where it went.
export function mixedUp(st, mushaf) {
  const pairs = new Map();
  for (const [id, h] of st.history) for (const r of h) if (r.jump) { const to = mushaf.resolve(r.jump), k = `${id}-${to}`; if (to && to !== id) pairs.set(k, { from: id, to, times: (pairs.get(k)?.times || 0) + 1 }); }
  return [...pairs.values()].sort((a, b) => b.times - a.times || a.from - b.from);
}

// One page or one surah: its ayahs, how strong they are, and what has happened to them.
export function place(st, mushaf, day, { page, surah }) {
  const d = toDay(day), recall = strengths(st, day), s = surah && mushaf.surahs[surah - 1];
  const [a, b] = page ? mushaf.span.get(page) : [s.first_ayah, s.first_ayah + s.ayahs - 1], all = stretch(st, mushaf, recall, d, a, b);
  const pages = [];
  for (let p = mushaf.page[a - 1]; p <= mushaf.page[b - 1]; p++) {
    const info = mushaf.pageInfo(p); info.ayahs = [];
    for (let id = info.first_ayah; id <= info.last_ayah; id++) info.ayahs.push({ id, ref: mushaf.ref(id), rects: mushaf.rects[id - 1], state: a <= id && id <= b && st.scheduled[id - 1] ? judge(st, recall(id), st.snap.due[id - 1] <= d) : null });
    pages.push(info);
  }
  const past = new Map(); let next = null, paused = 0;
  for (let id = a; id <= b; id++) {
    if (st.paused[id - 1]) paused++;
    if (st.scheduled[id - 1]) next = next === null ? st.snap.due[id - 1] : Math.min(next, st.snap.due[id - 1]);
    for (const r of st.history.get(id) || []) { const k = `${r.day}${r.first ? 'a' : 'b'}`; if (!past.has(k)) past.set(k, { date: toIso(r.day), added: r.first, ayahs: 0, again: 0, hard: 0 }); const x = past.get(k); x.ayahs++; if (r.rating === AGAIN) x.again++; if (r.rating === HARD) x.hard++; }
  }
  const from = mushaf.name(a), to = mushaf.name(b);
  return { page: page || null, surah: s ? { id: s.id, name: s.name } : null, title: page ? `Page ${page}` : s.name, covers: page ? (from === to ? from : `${from} to ${to}`) : pages.length > 1 ? `Pages ${pages[0].page} to ${pages.at(-1).page}` : `Page ${pages[0].page}`,
    ...all, paused, lines: mushaf.lines(a, b), next: next === null ? null : toIso(Math.max(next, d)), pages, history: [...past.values()].sort((x, y) => (x.date < y.date ? 1 : x.date > y.date ? -1 : x.added - y.added)),
    before: page ? (page > mushaf.firstPage ? page - 1 : null) : surah > 1 ? surah - 1 : null, after: page ? (page < mushaf.lastPage ? page + 1 : null) : surah < 114 ? surah + 1 : null };
}

// The runs of scheduled ayahs inside a range, for reciting a page or surah of your own choice.
export function scheduledRuns(st, a, b) {
  const out = [];
  for (let id = a; id <= b; id++) if (st.scheduled[id - 1]) { if (out.at(-1)?.[1] === id - 1) out.at(-1)[1] = id; else out.push([id, id]); }
  return out;
}
