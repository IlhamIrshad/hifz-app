// The whole app state is worked out from one shared history of events, so two devices holding the same
// events always show the same schedule and progress, whatever order the events reached them in.
//
// Every event is {id, at, dev, type, ...}: `at` is when it happened (ms), and (at, id) is the one order used
// everywhere. Events are never changed or deleted, except a device's own unsubmitted draft marks.
//
//   plan      {day, run, extra, items: [[start, end, budgetPages, weight]]}   the passages planned for a day
//   newadd    {day, start, end}                                              new material about to be recited
//   pick      {day, start, end, of}                                          a stretch chosen to recite that day; `of`: the rest of a passage stopped early
//   draft     {pid, attempt, marks, partner_done}                            marks before submitting (latest wins)
//   submit    {pid, kind, date, start, end, day, self, partner}              a graded passage
//   correct   {target, self, partner}  /  undo {target, day}                 of a submit event
//   drop      {pid}
//   join      {pids}  or  {apart: pid}                                       open passages that touch, made into the first of them, or undone
//   schedule  {action: pause|resume|remove, start, end}
//   config    {changes}
//   pair      {ayah, to, day}                                                 an ayah mixed up with another, added afterwards
//   note      {ayah, text, with}                                             a tip on an ayah, or on a pair (latest wins)
//   goal      {juz: [..], by} or {off: true}                                  what to have in the schedule, and by when
//   queue     {items: [[start, end]], v}                                     new material lined up, in order (latest wins); v: 2 since
//                                                                            a juz is lined up from its beginning
//   break     {on, day}                                                      hold the run of days while ill or travelling
//   reminders {on, sub, tz}                                                  whether, and how, to remind this device
//   test      {day, asked: [ids], ahead, missed: [ids]}                       a short test; missed ayahs count as Again that day
//   heard     {pid, places, slips, ...}                                      how the second listener's suggestions did (counts only)
import { DEFAULTS } from './config.js';
import { toDay } from './days.js';
import { AGAIN, GOOD, HARD, REVIEW, Scheduler } from './fsrs.js';
import { fromTheStart } from './upnext.js';

export const GRADE = { again: AGAIN, hard: HARD, good: GOOD };
export const NAME = { 1: 'again', 2: 'hard', 3: 'good' };
export const inOrder = (a, b) => a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
export const planPid = (day, start, end) => `${day}.${start}-${end}`;
export const emptyDraft = () => ({ self: {}, partner: {}, partner_done: false });

const markOf = (marks, id) => {
  const m = marks?.[id];
  const grade = GRADE[m?.grade] || GOOD;
  return { grade, error: grade === AGAIN ? m.error || null : null, jump: grade === AGAIN ? m.jump || null : null };
};

// The final grade is the worse of the two attempts; on a tie the self-attempt's error counts.
export function combine(id, self, partner) {
  const s = markOf(self, id), p = partner ? markOf(partner, id) : null;
  const worst = !p || s.grade <= p.grade ? s : p;
  return { rating: worst.grade, self: s, partner: p, error: worst.error, jump: worst.jump };
}

export function buildState(mushaf, events) {
  const n = mushaf.n, ordered = [...events].sort(inOrder);
  const corrected = new Map(), undone = new Map();
  let cfg = { ...DEFAULTS };
  for (const e of ordered) {
    if (e.type === 'correct') corrected.set(e.target, e);
    else if (e.type === 'undo') undone.set(e.target, e);
    else if (e.type === 'config') cfg = { ...cfg, ...e.changes };
  }
  const scheduled = new Uint8Array(n), paused = new Uint8Array(n), added = new Int32Array(n);
  const history = new Map();   // ayah id -> its reviews, in order
  const passages = new Map();  // in the order they came to be
  const runs = new Map(), planned = new Set(), duplicates = [];
  const practised = new Map();  // day -> the submissions made on it
  const free = new Set();       // days with nothing to revise
  const breaks = [], reminders = new Map(), pairs = [], notes = new Map(), tests = [];
  let order = 0, submissions = 0, queue = [], goal = null;

  const touches = (p, a, b) => p.start <= b && a <= p.end;
  for (const e of ordered) {
    order++;
    if (e.type === 'plan') {
      if (!e.extra) {
        if (e.run === 0 && planned.has(e.day)) continue;  // two devices planned the same day apart: the first plan counts
        planned.add(e.day);
        if (!e.items.length && ![...passages.values()].some(p => p.status === 'open')) free.add(toDay(e.day));
      }
      runs.set(e.day, (runs.get(e.day) || 0) + 1);
      for (const [start, end, budget, weight] of e.items) {
        const pid = planPid(e.day, start, end);
        const busy = [...passages.values()].some(p => (p.status === 'open' || (p.status === 'submitted' && p.date === e.day)) && touches(p, start, end));
        const whole = () => { for (let i = start - 1; i < end; i++) if (!scheduled[i]) return false; return true; };
        if (passages.get(pid)?.status === 'submitted' || busy || !whole()) continue;
        passages.set(pid, { id: pid, date: e.day, kind: e.extra ? 'extra' : 'review', status: 'open', start, end, budget, weight, order, draft: emptyDraft() });
      }
    } else if (e.type === 'newadd') {
      passages.set(`add.${e.id}`, { id: `add.${e.id}`, date: e.day, kind: 'add', status: 'open', start: e.start, end: e.end, of: e.of, budget: null, weight: null, order, draft: emptyDraft() });
    } else if (e.type === 'pick') {
      const pid = `pick.${e.id}`;
      passages.set(pid, { id: pid, date: e.day, kind: 'extra', picked: true, status: 'open', start: e.start, end: e.end, of: e.of, budget: null, weight: null, order, draft: emptyDraft() });
    } else if (e.type === 'draft') {
      const p = passages.get(e.pid);
      if (p?.status !== 'open') continue;
      if (e.attempt) p.draft[e.attempt] = e.marks || {};
      if (typeof e.partner_done === 'boolean') p.draft.partner_done = e.partner_done;
      if ('upto' in e) { if (e.upto) p.draft.upto = e.upto; else delete p.draft.upto; }
    } else if (e.type === 'drop') {
      const p = passages.get(e.pid);
      if (p?.status === 'open') p.status = 'dropped';
    } else if (e.type === 'join' && e.apart) {
      const p = passages.get(e.apart); if (p?.status !== 'open' || !p.alone) continue;
      p.end = p.alone; delete p.alone; for (const q of passages.values()) if (q.joined === p.id && q.status === 'dropped') { q.status = 'open'; delete q.joined; }
    } else if (e.type === 'join') {
      const list = e.pids.map(pid => passages.get(pid)), first = list[0];
      if (list.some(p => p?.status !== 'open') || list.some((p, i) => i && p.start !== list[i - 1].end + 1)) continue;  // something happened to one of them on another device
      first.alone ??= first.end; first.end = list.at(-1).end; first.picked = list.every(p => p.picked); first.kind = list.some(p => p.kind === 'review') ? 'review' : first.kind;
      for (const p of list.slice(1)) { for (const q of passages.values()) if (q.joined === p.id) q.joined = first.id; p.status = 'dropped'; p.joined = first.id; if (p.alone) { p.end = p.alone; delete p.alone; } }
    } else if (e.type === 'break') breaks.push(e);
    else if (e.type === 'reminders') reminders.set(e.dev, e);
    else if (e.type === 'queue') queue = e.v ? e.items : fromTheStart(e.items, mushaf);
    else if (e.type === 'goal') goal = e.off ? null : { juz: e.juz, by: e.by };
    else if (e.type === 'pair') pairs.push(e);
    else if (e.type === 'heard') { const p = passages.get(e.pid); if (p && !p.recorded) p.recorded = e.seconds; }
    else if (e.type === 'test') {
      tests.push(e);
      for (const id of e.missed) if (scheduled[id - 1]) history.get(id).push({ day: toDay(e.day), order, first: false, test: true, submit: e.id, date: e.day, rating: AGAIN, self: { grade: AGAIN, error: null, jump: null }, partner: null, error: null, jump: null });
    }
    else if (e.type === 'note') { if (e.text) notes.set(e.ayah, e); else notes.delete(e.ayah); }
    else if (e.type === 'submit') {
      const back = undone.get(e.id);  // taken back the same day, it never happened; later, the day was still revised
      if (!back || (back.day && back.day > e.day)) {
        submissions++;
        if (!practised.has(toDay(e.day))) practised.set(toDay(e.day), new Set());
        practised.get(toDay(e.day)).add(e.id);
      }
      let p = passages.get(e.pid);
      if (!p) passages.set(e.pid, p = { id: e.pid, date: e.date, kind: e.kind, status: 'open', start: e.start, end: e.end, budget: null, weight: null, order, draft: emptyDraft() });
      if (undone.has(e.id)) {  // taken back: open again, with its marks ready to fix
        p.status = 'open';
        p.draft = { self: e.self || {}, partner: e.partner || {}, partner_done: !!e.partner };
        continue;
      }
      if (p.status === 'submitted') { duplicates.push(e.id); continue; }  // graded on two devices: the earlier one counts
      const marks = corrected.get(e.id) || e, isAdd = e.kind === 'add', day = toDay(e.day);
      p.status = 'submitted'; p.extra = Math.max(0, e.end - p.end); p.end = e.end; p.recorded = e.recorded || null; p.submit = e.id; p.finished = e.day; p.corrected = corrected.has(e.id); p.graded = [];
      for (let id = e.start; id <= e.end; id++) {
        const i = id - 1;
        if (isAdd ? scheduled[i] || paused[i] : !scheduled[i]) continue;
        if (isAdd) { scheduled[i] = 1; added[i] = day; }
        if (!history.has(id)) history.set(id, []);
        history.get(id).push({ day, order, first: isAdd, submit: e.id, date: e.day, ...combine(id, marks.self, isAdd ? null : marks.partner) });
        p.graded.push(id);
      }
    } else if (e.type === 'schedule') {
      const hit = [];
      for (let i = e.start - 1; i < e.end; i++) {
        if (e.action === 'resume' ? !paused[i] : !(scheduled[i] || (e.action === 'remove' && paused[i]))) continue;
        hit.push(i + 1);
        scheduled[i] = e.action === 'resume' ? 1 : 0;
        paused[i] = e.action === 'pause' ? 1 : 0;
      }
      if (e.action !== 'resume') for (const p of passages.values()) {
        if (p.status === 'open' && p.kind !== 'add' && hit.some(id => p.start <= id && id <= p.end)) p.status = 'dropped';
      }
    }
  }

  // each ayah's card, by replaying its reviews with the settings in force now
  const sched = new Scheduler(cfg), cards = new Array(n).fill(null), reviews = [];
  for (const [id, list] of history) {
    list.sort((a, b) => a.day - b.day || a.order - b.order);
    let card = null;
    for (const r of list) {
      if (r.first) card = null;
      r.elapsed = card ? r.day - card.last : null;
      r.predicted = card ? sched.recall(card.s, r.elapsed) : null;
      card = sched.review(card, r.rating, r.day, id);
      reviews.push({ ayah: id, ...r });
    }
    if (scheduled[id - 1] || paused[id - 1]) cards[id - 1] = card;
  }
  // a passage left open by one device's plan, all of it since recited through another's
  for (const p of passages.values()) {
    if (p.status !== 'open' || p.kind === 'add') continue;
    let done = true;
    for (let id = p.start; done && id <= p.end; id++) done = !!history.get(id)?.some(r => r.order > p.order && r.day >= toDay(p.date));
    if (done) p.status = 'covered';
  }

  const snap = { n, lengths: mushaf.lengths, cum: mushaf.cum, pages: mushaf.page, surahs: mushaf.surah, scheduled,
    s: new Float64Array(n).fill(1), last: new Int32Array(n), due: new Int32Array(n), relearning: new Uint8Array(n) };
  cards.forEach((c, i) => { if (c) { snap.s[i] = c.s; snap.last[i] = c.last; snap.due[i] = c.due; snap.relearning[i] = c.state !== REVIEW ? 1 : 0; } });
  return { cfg, sched, cards, snap, scheduled, paused, added, passages, history, reviews, runs, planned, duplicates,
    practised, free, breaks, reminders, submissions, queue, goal, pairs, notes, tests };
}
