// "Juz 28 to 30 by 8 February": when will it really be done? The answer comes from playing the schedule forward day by
// day with the real planner: this person's strengths, their pages a day, the rules of Up next, and how often they revise.
// Slips are drawn at the predicted rate, the same ones each time, so the answer only moves when something has changed.
import { toDay, toIso } from './days.js';
import { AGAIN, GOOD, REVIEW, Scheduler } from './fsrs.js';
import { planDay } from './planner.js';
import { prefix } from './picker.js';
import { KeyedRandom, unit } from './repeatable.js';
import { juzes, streak } from './streak.js';
import { juzParts, nextPiece } from './upnext.js';

const HORIZON = 300, SPARE = 0.1, LEAST_SPARE = 3;  // days ahead at most; "tight" below a tenth of the time left, or 3 days
const BENEFIT = 7, SELDOM = 0.9;  // days; below this share, revising every day is the first thing to suggest
const LADDER = [[null, 2], [10, 1], [10, 2], [15, 2], [20, 2], [20, 3], [30, 3]];  // pages a day, new pieces a day: gentlest first

export const goalRanges = (st, mushaf, goal) => { const list = [...goal.juz].sort((a, b) => a - b), parts = list.map(j => juzParts(st, mushaf, j)); return (parts.length > 1 && parts[0][0][0] > parts[0].at(-1)[0] ? parts.reverse() : parts).flat(); };
export const goalName = goal => { const [a, b] = [Math.min(...goal.juz), Math.max(...goal.juz)]; return a === b ? `Juz ${a}` : `Juz ${a} to ${b}`; };

// The share of days revised over the last four weeks, counting a full week on top as the benefit of the doubt: a few
// missed days early on say little about the months ahead.
export function regularity(st, day) {
  const { marks } = streak(st, day), now = toDay(day), days = Object.entries(marks).filter(([d]) => toDay(d) < now && toDay(d) >= now - 28), counted = days.filter(([, m]) => m !== 'break' && m !== 'free');
  return (counted.filter(([, m]) => m === 'done').length + BENEFIT) / (counted.length + BENEFIT);
}

export function project(st, mushaf, day, ranges, { budget = st.cfg.daily_budget_pages, pieces = st.cfg.new_pieces_per_day, regular = regularity(st, day), by = null, horizon = HORIZON, juz = [] } = {}) {
  const cfg = { ...st.cfg, daily_budget_pages: budget, new_pieces_per_day: pieces }, sched = new Scheduler(cfg), plain = new Scheduler(cfg, { fuzz: false }), first = toDay(day), lpp = cfg.lines_per_page;
  // only the part of the mushaf that matters: what is scheduled, and what is to be added
  let lo = Math.min(...ranges.map(r => r[0])), hi = Math.max(...ranges.map(r => r[1]));
  for (let i = 0; i < mushaf.n; i++) if (st.scheduled[i]) { lo = Math.min(lo, i + 1); hi = Math.max(hi, i + 1); }
  const cut = x => x.slice(lo - 1, hi), n = hi - lo + 1, lengths = cut(mushaf.lengths);
  const snap = { n, lengths, cum: prefix(lengths), pages: cut(mushaf.page), surahs: cut(mushaf.surah), scheduled: cut(st.snap.scheduled), s: cut(st.snap.s), last: cut(st.snap.last), due: cut(st.snap.due), relearning: cut(st.snap.relearning) };
  const cards = st.cards.slice(lo - 1, hi), whole = { cfg, scheduled: st.scheduled.slice(), paused: st.paused };
  const put = (sn, cs, i, c) => { cs[i] = c; sn.scheduled[i] = 1; sn.s[i] = c.s; sn.last[i] = c.last; sn.due[i] = c.due; sn.relearning[i] = c.state !== REVIEW ? 1 : 0; };
  const mean = cfg.budget_distribution.reduce((t, x) => t + x.pages * x.p, 0) / cfg.budget_distribution.reduce((t, x) => t + x.p, 0), fcfg = { ...cfg, budget_distribution: [{ pages: mean, p: 1 }], weight_noise: 0 };
  const fits = (d, a, b) => {  // the same question Up next asks: does any of the next 30 days go over?
    const sn = { ...snap }, cs = cards.slice(); for (const k of ['scheduled', 's', 'last', 'due', 'relearning']) sn[k] = snap[k].slice();
    for (let id = a; id <= b; id++) if (!sn.scheduled[id - lo]) put(sn, cs, id - lo, plain.review(null, GOOD, d, id));
    const rng = new KeyedRandom('forecast');
    for (let k = 0; k < cfg.forecast_days; k++) { let lines = 0; for (const p of planDay(sn, d + k, fcfg, plain, rng, { budgetLines: 1e9 })) { for (let i = p.start; i <= p.end; i++) put(sn, cs, i, plain.review(cs[i], GOOD, d + k, lo + i)); lines += p.lines; } if (lines > budget * lpp + 1e-9) return false; }
    return true;
  };
  const total = ranges.reduce((t, [a, b]) => t + mushaf.lines(a, b), 0), left = () => ranges.reduce((t, [a, b]) => { for (let id = a; id <= b; id++) if (!whole.scheduled[id - 1] && !st.paused[id - 1]) t += mushaf.lengths[id - 1]; return t; }, 0);
  const all = j => { const [, a, b] = juzes(mushaf)[j - 1]; for (let id = a; id <= b; id++) if (!whole.scheduled[id - 1] && !st.paused[id - 1]) return false; return true; };
  const steps = juz.map(j => ({ juz: j, done: all(j), at: null }));
  const start = 1 - left() / total, share = []; let finish = left() ? null : day, atBy = null;
  const did = st.practised.has(first), added = [...st.passages.values()].filter(p => p.kind === 'add' && p.status === 'submitted' && p.finished === day).length;
  for (let k = 0; k < horizon && !finish; k++) {
    const d = first + k, iso = toIso(d);
    if (!k || did || unit(`goal:show:${iso}`) < regular) {
      let lines = 0;
      if (k || !did) for (const p of planDay(snap, d, cfg, sched, new KeyedRandom(`${iso}:0`), {})) { lines += p.lines; for (let i = p.start; i <= p.end; i++) put(snap, cards, i, sched.review(cards[i], unit(`goal:${lo + i}:${iso}`) < 1 - sched.recall(snap.s[i], d - snap.last[i]) ? AGAIN : GOOD, d, lo + i)); }
      for (let q = k ? 0 : added; q < pieces; q++) {
        let piece = null; for (const r of ranges) if ((piece = nextPiece(whole, mushaf, r))) break;
        if (!piece) break;
        const [a, b] = piece, l = mushaf.lines(a, b);
        if (lines + l > budget * lpp + 1e-9 || !fits(d, a, b)) break;
        for (let id = a; id <= b; id++) if (!whole.scheduled[id - 1] && !st.paused[id - 1]) { put(snap, cards, id - lo, sched.review(null, GOOD, d, id)); whole.scheduled[id - 1] = 1; }
      }
    }
    const x = 1 - left() / total; share.push(Math.round(x * 1000) / 1000);
    for (const y of steps) if (!y.done && !y.at && all(y.juz)) y.at = iso;
    if (x >= 1 - 1e-9) finish = iso;
    if (iso === by) atBy = x;
  }
  return { finish, steps, start, share, at_by: finish && by && finish <= by ? 1 : atBy, budget, pieces };
}

export function judge(day, by, finish) {
  if (!finish) return { state: 'off', spare: null };
  const spare = toDay(by) - toDay(finish), time = Math.max(1, toDay(by) - toDay(day));
  return { state: spare < 0 ? 'off' : spare < Math.max(LEAST_SPARE, time * SPARE) ? 'tight' : 'on', spare };
}

// Where things stand, and what would make it: the gentlest change that is enough, the date it would take as things are,
// and how much of it fits by the date.
export function assess(st, mushaf, day, goal) {
  const ranges = goalRanges(st, mushaf, goal), cfg = st.cfg, regular = regularity(st, day), opts = { regular, by: goal.by }, order = [...new Set(ranges.map(([a]) => juzes(mushaf).findLast(([, x]) => x <= a)[0]))], now = project(st, mushaf, day, ranges, { ...opts, juz: order }), verdict = judge(day, goal.by, now.finish), ways = [];
  if (verdict.state !== 'on' && now.finish !== day) {
    let near = null, enough = false;
    if (regular < SELDOM) {
      const p = project(st, mushaf, day, ranges, { ...opts, regular: 1 }), j = judge(day, goal.by, p.finish);
      if (p.finish && (j.state !== 'off' || !now.finish || p.finish < now.finish)) ways.push({ kind: 'daily', finish: p.finish, spare: j.spare });
      enough = j.state === 'on';
    }
    const paces = [];
    for (const [b, q] of enough ? [] : LADDER) {
      const budget = b ?? cfg.daily_budget_pages, pieces = Math.max(q, b === null ? cfg.new_pieces_per_day + 1 : q);
      if (budget < cfg.daily_budget_pages || (budget === cfg.daily_budget_pages && pieces <= cfg.new_pieces_per_day)) continue;
      const p = project(st, mushaf, day, ranges, { ...opts, regular: Math.max(regular, SELDOM), budget, pieces, horizon: toDay(goal.by) - toDay(day) + 45 }), j = judge(day, goal.by, p.finish), way = { kind: 'pace', budget, pieces, finish: p.finish, spare: j.spare };
      if (j.state === 'on' || (j.state === 'tight' && verdict.state === 'off')) { paces.push(way); if (j.state === 'on') break; } else if (p.finish && (!near || p.finish < near.finish)) near = way;
    }
    if (paces.length > 2) paces.splice(1, paces.length - 2);
    if (!paces.length && near && !enough) paces.push(near);
    ways.push(...paces);
    if (now.finish) ways.push({ kind: 'date', by: toIso(toDay(now.finish) + Math.max(LEAST_SPARE, Math.ceil((toDay(now.finish) - toDay(day)) * SPARE))), finish: now.finish });
    if (goal.juz.length > 1) {  // fewer juz, in the order they are being added
      for (let k = order.length - 1; k > 0; k--) { const juz = order.slice(0, k), p = project(st, mushaf, day, goalRanges(st, mushaf, { juz }), { ...opts, horizon: toDay(goal.by) - toDay(day) + 1 }), j = judge(day, goal.by, p.finish); if (p.finish && j.state !== 'off') { ways.push({ kind: 'less', juz, name: goalName({ juz }), finish: p.finish, spare: j.spare }); break; } }
    }
  }
  return { day, goal, name: goalName(goal), regular, ...verdict, finish: now.finish, start: now.start, at_by: now.at_by, steps: now.steps, ways, budget: cfg.daily_budget_pages, pieces: cfg.new_pieces_per_day };
}

// The first day of the next Ramadan, by the Umm al-Qura calendar. Where it starts by sighting it can be a day out.
export function nextRamadan(day) {
  const f = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', { month: 'numeric', day: 'numeric', timeZone: 'UTC' });
  for (let d = toDay(day) + 1; d < toDay(day) + 400; d++) { const p = Object.fromEntries(f.formatToParts(new Date(d * 864e5)).map(x => [x.type, x.value])); if (+p.month === 9 && +p.day === 1) return toIso(d); }
  return null;
}
