// Daily planner and load forecast (hifz/planner.py). Works on `snap`, a snapshot of the cards:
// {n, lengths, cum, pages, surahs, scheduled, s, last, due, relearning}
import { EPS, bestWindow, runMinimums, stoppingPoints } from './picker.js';
import { KeyedRandom } from './repeatable.js';
import { GOOD, REVIEW, Scheduler } from './fsrs.js';

const MICRO = 1e6;

const drawBudget = (rng, cfg) => {
  const total = cfg.budget_distribution.reduce((t, d) => t + d.p, 0);
  return rng.choice(cfg.budget_distribution.map(d => d.pages), cfg.budget_distribution.map(d => d.p / total)) * cfg.lines_per_page;
};
// At least L_min + slack: an exact half page almost never falls on an ayah boundary.
const effectiveBudget = (B, cfg) => Math.max(B, cfg.min_passage_lines + cfg.budget_slack_lines);

// Weight of each ayah in millionths of a line (whole numbers, so sums and ties match on every device).
export function weigh(snap, day, cfg, sched, rng) {
  const w = new Float64Array(snap.n), must = new Uint8Array(snap.n);
  const noise = cfg.weight_noise > 0 ? rng.normal(0, cfg.weight_noise, snap.n) : null;
  for (let i = 0; i < snap.n; i++) {
    if (!snap.scheduled[i]) continue;
    const R = sched.recall(snap.s[i], day - snap.last[i]);
    const target = Math.min(sched.recall(snap.s[i], Math.max(snap.due[i] - snap.last[i], 1)), 1 - 1e-6);
    const due = snap.due[i];
    must[i] = (snap.relearning[i] && due <= day) || (cfg.overdue_grace_days !== null && due < day - cfg.overdue_grace_days) ? 1 : 0;
    let v = snap.lengths[i] * ((1 - R) / (1 - target) - cfg.theta);
    if (must[i]) v += cfg.relearn_bonus;
    if (noise) v += snap.lengths[i] * noise[i];
    w[i] = Math.floor(v * MICRO + 0.5);
  }
  return { w, must };
}

// A passage for each of these ayahs, longest waiting first: up to the next stopping point, and starting early enough to
// make a passage of the usual minimum. One that doesn't fit in the day is left out.
function rescue(list, snap, free, endOk, mins, w, room) {
  const { cum, n } = snap, out = [], lines = (a, b) => cum[b + 1] - cum[a];
  for (const i of [...list].sort((a, b) => snap.due[a] - snap.due[b] || a - b)) {
    if (!free[i]) continue;
    let end = i, a = i;
    while (endOk && !endOk[end]) { if (end + 1 >= n || !free[end + 1]) { end = -1; break; } end++; }
    if (end < 0) continue;
    while (lines(a, end) < mins[i] - EPS && a > 0 && free[a - 1]) a--;
    for (let e = end; lines(a, end) < mins[i] - EPS && e + 1 < n && free[e + 1];) { e++; if (!endOk || endOk[e]) end = e; }
    const l = lines(a, end);
    if (l > room + EPS) continue;
    let weight = 0; for (let k = a; k <= end; k++) weight += w[k] / MICRO;
    out.push({ start: a, end, lines: l, weight, budget: l });
    free.fill(0, a, end + 1); room -= l;
  }
  return out;
}

export function planDay(snap, day, cfg, sched, rng, { taken = null, budgetLines = null, extra = false } = {}) {
  const { w, must } = weigh(snap, day, cfg, sched, rng);
  const total = budgetLines === null ? cfg.daily_budget_pages * cfg.lines_per_page : budgetLines;
  const open = Uint8Array.from(snap.scheduled, (v, i) => (v && !(taken && taken[i]) ? 1 : 0));
  const endOk = cfg.end_at_page_or_surah ? stoppingPoints(snap.pages, snap.surahs, snap.scheduled) : null;
  const mins = runMinimums(snap.scheduled, snap.cum, cfg.min_passage_lines);
  const ok = win => win && (extra || win.weight > 0);
  const attempt = (dice, first) => {
    const free = open.slice(), out = rescue(first, snap, free, endOk, mins, w, total);
    let remaining = total; for (const p of out) remaining -= p.lines;
    while (remaining >= cfg.min_passage_lines - EPS) {
      let B = Math.min(effectiveBudget(drawBudget(dice, cfg), cfg), remaining);
      let win = bestWindow(w, snap.cum, free, B, mins, endOk);
      if (!ok(win) && B < remaining) {  // e.g. a due ayah longer than the drawn budget
        B = remaining;
        win = bestWindow(w, snap.cum, free, B, mins, endOk);
      }
      if (!ok(win)) break;
      out.push({ start: win.start, end: win.end, lines: win.lines, weight: win.weight / MICRO, budget: B });
      free.fill(0, win.start, win.end + 1);
      remaining -= win.lines;
    }
    return pickUpStranded(out, must, free, snap, w, remaining);
  };
  const longest = longestPassage(cfg);
  if (!cfg.agains_first || extra) return joinTouching(attempt(rng, []), longest);
  // Agains first: plan as usual, then plan again around any due Again that was left out, until none is (or nothing helps).
  const due = []; for (let i = 0; i < snap.n; i++) if (open[i] && snap.relearning[i] && snap.due[i] <= day) due.push(i);
  const covers = (p, i) => p.start <= i && i <= p.end, first = new Set(), dice = rng.copy();
  let plan = attempt(rng, []);
  for (;;) {
    const missed = due.filter(i => !first.has(i) && !plan.some(p => covers(p, i)));
    if (!missed.length) break;
    for (const i of missed) first.add(i);
    plan = attempt(dice.copy(), first);
  }
  plan = joinTouching(plan, longest);
  const holds = plan.map(p => due.some(i => covers(p, i)));
  return [...plan.filter((_, k) => holds[k]), ...plan.filter((_, k) => !holds[k])];
}

// Passages are picked one at a time, so two of them can turn out to touch. Those are one stretch to recite, up to the
// longest passage there may be. It takes the place of the first of them in the plan.
export const longestPassage = cfg => Math.max(...cfg.budget_distribution.map(d => d.pages)) * cfg.lines_per_page;
function joinTouching(plan, longest) {
  const out = [...plan], order = [...plan].sort((a, b) => a.start - b.start); let a = order[0];
  for (const b of order.slice(1)) {
    const lines = a.lines + b.lines;
    if (a.end + 1 !== b.start || lines > longest + EPS) { a = b; continue; }
    const one = { start: a.start, end: b.end, lines, weight: a.weight + b.weight, budget: Math.max(a.budget, b.budget, lines) }, [i, j] = [out.indexOf(a), out.indexOf(b)].sort((x, y) => x - y);
    out[i] = one; out.splice(j, 1); a = one;
  }
  return out;
}

// A due Again just before a planned passage, with no page or surah end left to stop at, can't have a passage
// of its own: start the next passage earlier instead, if the day's budget allows.
function pickUpStranded(plan, must, free, snap, w, remaining) {
  for (const p of [...plan].sort((a, b) => a.start - b.start)) {
    let a = p.start, first = -1;
    while (a > 0 && free[a - 1]) {
      a--;
      if (snap.cum[p.start] - snap.cum[a] > remaining + EPS) break;
      if (must[a]) first = a;
    }
    if (first < 0) continue;
    const extra = snap.cum[p.start] - snap.cum[first];
    free.fill(0, first, p.start);
    remaining -= extra;
    p.start = first;
    p.lines += extra;
    p.budget = Math.max(p.budget, p.lines);
    p.weight = 0;
    for (let i = first; i <= p.end; i++) p.weight += w[i] / MICRO;
  }
  return plan;
}

// The day's passages within what is left of the budget; `runsToday` counts earlier plans for the day.
export function planToday(snap, day, dayIso, cfg, { runsToday, taken, usedLines, extra }) {
  const sched = new Scheduler(cfg), rng = new KeyedRandom(`${dayIso}:${runsToday}`);
  const budgetLines = extra ? effectiveBudget(drawBudget(rng, cfg), cfg) : cfg.daily_budget_pages * cfg.lines_per_page - usedLines;
  return planDay(snap, day, cfg, sched, rng, { taken, budgetLines: Math.max(budgetLines, 0), extra });
}

// Pages a day the planner would schedule with no daily cap if every review passed. `newAyahs` are added today with Good.
export function forecast(snap0, cards0, day, cfg, days = cfg.forecast_days, newAyahs = []) {
  const snap = { ...snap0 };
  for (const k of ['scheduled', 's', 'last', 'due', 'relearning']) snap[k] = snap0[k].slice();
  const sched = new Scheduler(cfg, { fuzz: false }), cards = cards0.slice();
  const put = (i, c) => {
    cards[i] = c; snap.scheduled[i] = 1; snap.s[i] = c.s; snap.last[i] = c.last; snap.due[i] = c.due;
    snap.relearning[i] = c.state !== REVIEW ? 1 : 0;
  };
  for (const id of newAyahs) if (!snap.scheduled[id - 1]) put(id - 1, sched.review(null, GOOD, day, id));
  const total = cfg.budget_distribution.reduce((t, d) => t + d.p, 0);
  const mean = cfg.budget_distribution.reduce((t, d) => t + d.pages * d.p, 0) / total;
  const fcfg = { ...cfg, budget_distribution: [{ pages: mean, p: 1 }], weight_noise: 0 };
  const rng = new KeyedRandom('forecast'), load = [];
  for (let k = 0; k < days; k++) {
    let lines = 0;
    for (const p of planDay(snap, day + k, fcfg, sched, rng, { budgetLines: 1e9 })) {
      for (let i = p.start; i <= p.end; i++) put(i, sched.review(cards[i], GOOD, day + k, i + 1));
      lines += p.lines;
    }
    load.push(lines / cfg.lines_per_page);
  }
  return load;
}
