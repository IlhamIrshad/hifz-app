// Days revised in a row, and what a finished passage is worth telling you. All of it is worked out from the shared
// history, so every device shows the same. Good grades are never rewarded: an ayah left unmarked counts as Good, so a
// reward for it would be a reward for overlooking mistakes. Finding a slip counts as progress, and so does repairing one.
import { toDay, toIso } from './days.js';
import { AGAIN, HARD } from './fsrs.js';

const MILESTONES = { 7: 'A whole week of revision', 30: 'Thirty days of revision', 50: 'Fifty days of revision', 100: 'A hundred days of revision', 200: 'Two hundred days of revision', 365: 'A whole year of revision' };
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const weekday = iso => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' });
const dayMonth = iso => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });

// One submitted passage keeps the day. A missed day uses up a rest day, if one has been earned. A day on a break, or
// one with nothing to revise, holds the run without adding to it. `today` stays open until it is over.
export function streak(st, today) {
  const { cfg, practised, breaks, free } = st, now = toDay(today), marks = new Map();
  let run = 0, longest = 0, before = 0 /* the best run that has ended */, rest = 0, onBreak = null, earned = false, ever = false, k = 0;
  const first = practised.size ? Math.min(...practised.keys(), now) : now;
  for (let d = first; d <= now; d++) {
    while (k < breaks.length && toDay(breaks[k].day) <= d) { const b = breaks[k++]; onBreak = b.on ? onBreak ?? b.day : null; }
    earned = false;
    if (practised.has(d)) {
      run++;
      if (cfg.rest_day_every && run % cfg.rest_day_every === 0 && rest < cfg.rest_days_max) { rest++; earned = true; ever = true; }
      longest = Math.max(longest, run);
      marks.set(d, 'done');
    } else if (onBreak) marks.set(d, 'break');
    else if (d === now) marks.set(d, 'today');
    else if (free.has(d)) marks.set(d, 'free');
    else if (run && rest) { rest--; marks.set(d, 'rest'); }
    else { marks.set(d, 'missed'); before = longest; run = 0; rest = 0; }
  }
  const monday = now - (new Date(now * 864e5).getUTCDay() + 6) % 7, done = practised.has(now);
  return {
    days: run, done, longest, rest_days: rest, on_break: !!onBreak, break_since: onBreak,
    to_next_rest: cfg.rest_day_every && rest < cfg.rest_days_max ? cfg.rest_day_every - run % cfg.rest_day_every : null,
    rest_name: ever ? 'next' : 'first', earned_rest: done && earned, record: done && before > 0 && run === before + 1, covered: marks.get(now - 1) === 'rest',
    marks: Object.fromEntries([...marks].map(([d, s]) => [toIso(d), s])),
    week: Array.from({ length: 7 }, (_, i) => ({ date: toIso(monday + i), today: monday + i === now, state: marks.get(monday + i) || (monday + i < now ? 'before' : 'ahead') })),
  };
}

// Ayahs in a stretch that went wrong the last time they were recited.
export function slipsIn(st, start, end) {
  const out = [];
  for (let id = start; id <= end; id++) if (st.history.get(id)?.at(-1)?.rating === AGAIN) out.push(id);
  return out;
}

export const juzes = mushaf => mushaf.juz.map(([a, b]) => mushaf.id(a, b)).map((a, i, all) => [i + 1, a, (all[i + 1] ?? mushaf.n + 1) - 1]);
const juzOf = (mushaf, id) => juzes(mushaf).find(([, a, b]) => a <= id && id <= b);
const list = refs => (refs.length < 2 ? refs.join('') : refs.length <= 4 ? `${refs.slice(0, -1).join(', ')} and ${refs.at(-1)}` : `${refs.slice(0, 3).join(', ')} and ${refs.length - 3} more`);

// What to say after a passage: the most telling things first, at most `most` of them.
export function finishFacts(st, mushaf, p, today, { left, leftLength, most = 3 }) {
  const facts = [], say = (title, note = '') => facts.push({ title, note }), refs = ids => list(ids.map(id => mushaf.ref(id)));
  const graded = p.graded.map(id => { const h = st.history.get(id), i = h.findIndex(r => r.submit === p.submit); return { id, r: h[i], was: h[i].first ? null : h[i - 1] }; });
  const repaired = graded.filter(x => x.was?.rating === AGAIN && x.r.rating > AGAIN).map(x => x.id);
  const found = graded.filter(x => x.r.rating === AGAIN).map(x => x.id), hesitant = graded.filter(x => x.r.rating === HARD).map(x => x.id);
  const s = streak(st, today), firstToday = [...(st.practised.get(toDay(today)) || [])][0] === p.submit;

  if (firstToday && s.record) say(`Your longest run yet: ${s.days} days`, `The one before was ${s.days - 1}`);
  if (firstToday && st.cfg.run_goal && s.days === st.cfg.run_goal) say(`You reached your ${s.days} days`, 'Tap the star on Today to choose what to aim for next');
  else if (firstToday && MILESTONES[s.days]) say(MILESTONES[s.days]);
  if (p.kind === 'add') {
    const on = new Set(p.graded), whole = (a, b) => { let mine = false; for (let id = a; id <= b; id++) { if (!st.scheduled[id - 1]) return false; mine ||= on.has(id); } return mine; };
    const juz = juzes(mushaf).filter(([, a, b]) => whole(a, b));
    for (const [j] of juz) say(`All of juz ${j} is in your schedule`);
    const surahs = mushaf.surahs.filter(x => whole(x.first_ayah, x.first_ayah + x.ayahs - 1)).map(x => x.name);
    if (surahs.length && !juz.length) say(`${list(surahs)} ${surahs.length === 1 ? 'is' : 'are'} complete`, 'Every ayah is now in your schedule');
  }
  if (repaired.length) say(`${plural(repaired.length, 'slip')} repaired`, `${refs(repaired)} went wrong last time`);
  if (p.extra) say(`${plural(p.extra, 'extra ayah')} recited`, `Up to ${mushaf.ref(p.end)}, counted as reviewed today`);
  if (found.length) {
    const back = Math.min(...found.map(id => st.snap.due[id - 1])), when = back - toDay(today);
    say(`${plural(found.length, p.kind === 'add' ? 'slip' : 'new slip')} found`, `${refs(found)} ${found.length === 1 ? 'comes' : 'come'} back ${when <= 1 ? 'tomorrow' : `on ${weekday(toIso(back))}`}`);
  }
  if (firstToday && s.earned_rest) say('You earned a rest day', `${plural(s.rest_days, 'rest day')} saved. A missed day uses one by itself`);
  if (!left && p.kind !== 'add') say('That’s everything for today');
  const pages = new Map();
  for (const r of st.reviews) pages.set(r.day, (pages.get(r.day) || 0) + mushaf.lengths[r.ayah - 1] / st.cfg.lines_per_page);
  const mine = p.graded.reduce((t, id) => t + mushaf.lengths[id - 1], 0) / st.cfg.lines_per_page, now = toDay(today), here = pages.get(now) || 0;
  const best = Math.max(0, ...[...pages].filter(([d]) => d < now).map(([, v]) => v));
  if (best && here > best && here - mine <= best) say('Your biggest day yet', `${pagesText(here)} recited today`);
  if (hesitant.length) say(`${plural(hesitant.length, 'hesitation')} noted`, `${refs(hesitant)} will come back sooner`);

  // Quieter facts, different ones each time, when there is not much else to tell.
  const total = [...pages.values()].reduce((a, b) => a + b, 0), since = toIso(Math.min(...pages.keys()));
  const [at, a, b] = juzOf(mushaf, p.start), inJuz = st.scheduled.subarray(a - 1, b).reduce((x, y) => x + y, 0) / (b - a + 1);
  const quiet = [
    left && [`${plural(left, 'passage')} left today`, `about ${leftLength}`],
    [`${pagesText(total)} recited in all`, `since ${dayMonth(since)}`],
    s.to_next_rest && [`${plural(s.to_next_rest, 'day')} to your ${s.rest_name} rest day`, ''],
    [`${plural(st.practised.size, 'day')} revised in all`, `since ${dayMonth(since)}`],
    inJuz < 1 && [`${Math.floor(inJuz * 100)}% of juz ${at} is in your schedule`, ''],
    [`${plural(st.scheduled.reduce((x, y) => x + y, 0), 'ayah')} in your schedule`, ''],
  ];
  const wanted = Math.min(most, 2);
  for (let k = 0; facts.length < wanted && k < quiet.length; k++) { const f = quiet[(st.submissions * 2 + k) % quiet.length]; if (f) say(...f); }
  return { facts: facts.slice(0, most), first_today: firstToday, streak: s };
}

// How long some lines take to recite, and in brackets with playing the recording back as well: "4 min (8 with playback)".
export function minutesText(lines, secondsALine, speed = 1, { brackets = true } = {}) {
  const once = lines * secondsALine / 60, n = x => Math.max(1, Math.round(x)), both = n(once + once / speed);
  return `${n(once)} min${brackets && both > n(once) ? ` (${both} with playback)` : ''}`;
}
export function pagesText(pages) {
  if (pages < 0.3) return 'a few lines';
  const halves = Math.max(1, Math.round(pages * 2)), whole = Math.floor(halves / 2);
  return whole ? `${whole}${halves % 2 ? '½' : ''} ${halves === 2 ? 'page' : 'pages'}` : 'half a page';
}
