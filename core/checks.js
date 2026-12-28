// The weekly test, the look back at a week, and a run of days to aim for. All worked out from the shared history.
import { toDay, toIso } from './days.js';
import { unit } from './repeatable.js';
import { AGAIN } from './fsrs.js';

export const RUNS = [7, 14, 30, 66, 100, 200, 365];  // 66: about how long habits took to form in studies
export const WHEN = { fajr: 'after Fajr', dhuhr: 'after Dhuhr', asr: 'after Asr', maghrib: 'after Maghrib', isha: 'after Isha', bed: 'before bed' };

// Random places to carry on from: an ayah as the cue, then the next few. Places are spread over the surahs, and leave out
// what was recited today. The same day gives the same places, on every device, until a test is handed in.
export function testPlaces(st, mushaf, day) {
  const { test_questions: n, test_ayahs: ahead } = st.cfg, d = toDay(day), can = [];
  for (let id = 1; id + ahead <= mushaf.n; id++) {
    let ok = true;
    for (let k = 0; ok && k <= ahead; k++) ok = !!st.scheduled[id + k - 1] && mushaf.surah[id + k - 1] === mushaf.surah[id - 1] && st.snap.last[id + k - 1] < d;
    if (ok) can.push({ id, u: unit(`test:${day}:${st.tests.length}:${id}`) });
  }
  can.sort((a, b) => a.u - b.u || a.id - b.id);
  const out = [], used = new Map(), clear = id => out.every(x => Math.abs(x - id) > ahead);
  for (let most = 1; out.length < n && most <= n; most++) for (const { id } of can) {  // one from each surah first, then a second from some
    const s = mushaf.surah[id - 1];
    if (out.length < n && (used.get(s) || 0) < most && clear(id)) { out.push(id); used.set(s, (used.get(s) || 0) + 1); }
  }
  return out.sort((a, b) => unit(`order:${day}:${a}`) - unit(`order:${day}:${b}`));
}
export function testDue(st, mushaf, day) {
  const since = st.tests.length ? toDay(st.tests.at(-1).day) : st.practised.size ? Math.min(...st.practised.keys()) : null;
  return since !== null && toDay(day) - since >= st.cfg.test_every_days && testPlaces(st, mushaf, day).length === st.cfg.test_questions;
}
export const testScore = t => t && { date: t.day, asked: t.asked.length, clean: t.asked.filter(id => !t.missed.some(m => m > id && m <= id + t.ahead)).length };

// The seven days up to last Sunday. Null when nothing was revised.
export function lastWeek(st, mushaf, day) {
  const d = toDay(day), monday = d - (new Date(d * 864e5).getUTCDay() + 6) % 7, from = monday - 7, inside = x => x >= from && x < monday;
  let lines = 0, found = 0, repaired = 0;
  for (const [id, h] of st.history) h.forEach((r, i) => { if (!inside(r.day) || r.test) return; lines += mushaf.lengths[id - 1]; if (r.rating === AGAIN) found++; else if (i && h[i - 1].rating === AGAIN) repaired++; });
  const days = [...st.practised.keys()].filter(inside).length;
  if (!days) return null;
  const added = mushaf.surahs.filter(s => { for (let i = s.first_ayah - 1; i < s.first_ayah - 1 + s.ayahs; i++) if (!st.scheduled[i]) return false; return true; }).length;
  return { from: toIso(from), to: toIso(monday - 1), days, pages: Math.round(lines / st.cfg.lines_per_page * 10) / 10, found, repaired, surahs: added, test: testScore(st.tests.filter(t => inside(toDay(t.day))).at(-1)) || null, when: st.cfg.revise_when };
}

export function runView(st, s) {
  const goal = st.cfg.run_goal;
  return { days: s.days, longest: s.longest, goal, reached: !!goal && s.days >= goal, left: goal && s.days < goal ? goal - s.days : null, options: RUNS.filter(r => r > s.days).slice(0, 4).map(r => ({ days: r, left: r - s.days })) };
}
