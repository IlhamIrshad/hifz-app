// The same requests the laptop app's server answers (hifz/server.py), answered on the device from the shared history.
import { UserError, validate } from './config.js';
import { toDay, toIso, todayIso } from './days.js';
import { forecast, planToday, longestPassage } from './planner.js';
import { AGAIN, DEFAULT_PARAMETERS } from './fsrs.js';
import { GRADE, NAME, buildState, combine, emptyDraft, planPid } from './state.js';
import { goalName, goalRanges, nextRamadan } from './goal.js';
import { notesOn, ownPairs, suggestions } from './similar.js';
import { overview, place, scheduledRuns, troubleSpots } from './insights.js';
import { direction, juzParts, nextPiece, room, upNext } from './upnext.js';
import { finishFacts, juzes, pagesText, slipsIn, streak } from './streak.js';
import { lastWeek, runView, testDue, testPlaces, testScore } from './checks.js';

const round = (x, d) => { const k = 10 ** d; return Math.round((x + Number.EPSILON) * k) / k; };
const g = x => String(+(+x).toPrecision(6));
const PACE = 5, PACE_FROM = 10;  // seconds a line until there are recordings to go by, and how many of those count

// log: {events(), append(type, fields), draft(pid, attempt, fields)}
export function createApi(mushaf, log, { today = null } = {}) {
  let cached = null, version = null, baseForecast = null;
  const state = () => {
    if (version !== log.version) { cached = buildState(mushaf, log.events()); version = log.version; baseForecast = null; }
    return cached;
  };
  const dayNow = () => (today ? today() : todayIso(state().cfg));
  const lpp = () => state().cfg.lines_per_page;

  const passage = pid => {
    const p = state().passages.get(pid);
    if (!p) throw new UserError(`no passage ${pid}`);
    return p;
  };
  const gradable = (p, to = p.end) => {
    if (p.status === 'submitted') return p.graded;
    const st = state(), ids = [];
    for (let id = p.start; id <= to; id++) if (p.kind !== 'add' || !(st.scheduled[id - 1] || st.paused[id - 1])) ids.push(id);
    return ids;
  };
  // How far past its end a review can be recited and graded: what follows in the schedule without a gap, as much again as
  // the longest passage. New material ends where it was chosen to.
  const limitOf = p => {
    let to = p.end;
    if (p.kind !== 'add' && p.status === 'open') { const st = state(), most = longestPassage(st.cfg) + 1e-9; while (to < mushaf.n && st.scheduled[to] && mushaf.lines(p.end + 1, to + 1) <= most) to++; }
    return to;
  };
  const linesOf = p => mushaf.lines(p.start, p.end);
  const reviewOf = (p, id) => state().history.get(id).find(r => r.submit === p.submit);
  const tally = p => p.graded.reduce((t, id) => { t[NAME[reviewOf(p, id).rating]]++; return t; }, { again: 0, hard: 0, good: 0 });

  function summary(p) {
    const lines = linesOf(p), out = {
      id: p.id, date: p.date, kind: p.kind, status: p.status, lines, pages_len: round(lines / lpp(), 2), budget_pages: p.budget,
      start: mushaf.brief(p.start), end: mushaf.brief(p.end), cue: mushaf.cue(p.start), n_ayahs: p.end - p.start + 1,
      stop: mushaf.stop(p.end, lines, lpp()),
    };
    if (p.status === 'submitted') out.tally = tally(p);
    return out;
  }

  // Seconds to recite a line, from the last recordings; before there are any, a middling pace.
  function pace() {
    const all = [...state().passages.values()].filter(p => p.status === 'submitted' && p.recorded > 5).map(p => p.recorded / linesOf(p)).filter(x => x > 1 && x < 30).slice(-PACE_FROM).sort((a, b) => a - b);
    return { seconds: all.length ? round((all[(all.length - 1) >> 1] + all[all.length >> 1]) / 2, 2) : PACE, known: all.length > 0 };
  }
  function detail(pid) {
    const p = passage(pid), st = state(), out = summary(p), limit = limitOf(p), to = p.status === 'open' && p.draft.upto > p.end ? Math.min(p.draft.upto, limit) : p.end, grade = gradable(p, to), can = new Set(grade);
    out.limit = mushaf.brief(limit); out.recited = to > p.end ? mushaf.brief(to) : null;  // recited past the end
    out.pages = [];
    for (let pg = mushaf.page[p.start - 1]; pg <= mushaf.page[to - 1]; pg++) {
      const info = mushaf.pageInfo(pg);
      info.ayahs = [];
      for (let id = info.first_ayah; id <= info.last_ayah; id++) {
        info.ayahs.push({ id, surah: mushaf.surah[id - 1], ayah: mushaf.no[id - 1], rects: mushaf.rects[id - 1],
          in_passage: p.start <= id && id <= to, gradable: can.has(id), in_schedule: !!st.scheduled[id - 1] });
      }
      out.pages.push(info);
    }
    out.gradable = grade;
    out.practised = st.submissions;
    out.draft = p.status === 'submitted' ? emptyDraft() : p.draft;
    out.partner_allowed = p.kind !== 'add';
    out.notes = notesOn(st, mushaf, Array.from({ length: p.end - p.start + 1 }, (_, k) => p.start + k));
    if (p.status === 'submitted') {
      out.corrected = p.corrected;
      out.result = {};
      out.marks = { ...emptyDraft(), partner_done: grade.some(id => reviewOf(p, id).partner) };
      for (const id of grade) {
        const r = reviewOf(p, id);
        out.result[id] = { rating: r.rating, self: r.self.grade, partner: r.partner?.grade ?? null, error: r.error, jump: r.jump };
        for (const a of ['self', 'partner']) if (r[a] && r[a].grade < 3) out.marks[a][id] = { ...r[a], grade: NAME[r[a].grade] };
      }
    }
    return out;
  }

  // -------------------------------------------------------------- planning
  const lapsed = (p, day) => p.picked && p.status === 'open' && p.date !== day;  // chosen on an earlier day and never recited
  function takenAndUsed(day) {
    const taken = new Uint8Array(mushaf.n);
    let used = 0;
    for (const p of state().passages.values()) {
      if (p.status === 'dropped' || lapsed(p, day) || !(p.date === day || p.status === 'open')) continue;
      taken.fill(1, p.start - 1, p.end);
      if (p.kind === 'review' && p.status !== 'covered') used += linesOf(p);
    }
    return { taken, used };
  }
  function plan(day, extra) {
    const st = state(), { taken, used } = takenAndUsed(day), run = st.runs.get(day) || 0;
    const items = planToday(st.snap, toDay(day), day, st.cfg, { runsToday: run, taken, usedLines: used, extra });
    log.append('plan', { day, run, extra, items: items.map(p => [p.start + 1, p.end + 1, p.budget / st.cfg.lines_per_page, p.weight]) });
    return items.map(p => planPid(day, p.start + 1, p.end + 1));
  }
  // What is left from another day, or from a passage stopped early, can touch something else that is still open: those become
  // one passage. Not new material, not what they chose themselves, and nothing already begun: marked, or in `keep` (recorded).
  function joinOpen({ keep = [] }, day) {
    todayView(day);  // plans the day first, if nothing has yet
    const longest = longestPassage(state().cfg), begun = p => keep.includes(p.id) || Object.keys(p.draft.self).length || Object.keys(p.draft.partner).length || p.draft.partner_done || p.draft.upto;
    const list = [...state().passages.values()].filter(p => p.status === 'open' && p.kind !== 'add' && !(p.picked && !p.of) && !lapsed(p, day) && !begun(p)).sort((a, b) => a.start - b.start), groups = [];
    for (const p of list) { const g = groups.at(-1); if (g && g.at(-1).end + 1 === p.start && mushaf.lines(g[0].start, p.end) <= longest + 1e-9) g.push(p); else groups.push([p]); }
    const touching = groups.filter(g => g.length > 1);
    for (const g of touching) log.append('join', { pids: g.map(p => p.id) });
    return { joined: touching.length };
  }
  // Recite a page, surah or range of your own choosing: whatever of it is in the schedule.
  function pick(sel, day) {
    const [a, b] = mushaf.range(sel), runs = scheduledRuns(state(), a, b);
    if (!runs.length) throw new UserError('Nothing here is in your schedule yet. Add it first.');
    const ids = runs.map(([start, end]) => [...state().passages.values()].find(p => p.status === 'open' && !lapsed(p, day) && p.kind !== 'add' && p.start === start && p.end === end)?.id ?? `pick.${log.append('pick', { day, start, end }).id}`);
    return { passage_id: ids[0], passages: ids };
  }
  const crop = id => ({ ayah: mushaf.full(id), page: mushaf.pageInfo(mushaf.page[id - 1]) });  // what it takes to draw one ayah
  const oneAyah = ref => { const id = mushaf.resolve(ref); if (!id) throw new UserError('Choose an ayah, like 107:3.'); return id; };
  function ayahSheet(ref) {
    const st = state(), id = oneAyah(ref), n = st.notes.get(id), s = suggestions(st, mushaf, mushaf.similar || [], id);
    return { id, ref: mushaf.ref(id), name: mushaf.name(id), crop: crop(id), similar: { close: s.close, list: s.list.map(x => ({ ...x, crop: crop(x.id) })) }, note: n ? { text: n.text, with: n.with || null } : null, others: notesOn(st, mushaf, [id]).filter(x => x.id !== id) };
  }
  const withNotes = p => ({ ...p, notes: notesOn(state(), mushaf, p.surah ? Array.from({ length: p.surah.ayahs }, (_, k) => p.surah.first + k) : p.pages.flatMap(x => x.ayahs.map(a => a.id))) });
  function saveNote(body) {
    const id = oneAyah(body.ref), text = String(body.text || '').trim().slice(0, 500), to = body.with ? mushaf.ref(oneAyah(body.with)) : null, had = state().notes.get(id);
    if (text !== (had?.text || '') || (text && to !== (had?.with || null))) log.append('note', { ayah: id, text, with: text ? to : null });
    return { notes: notesOn(state(), mushaf, [id]) };
  }
  function savePair(body, day) {
    const id = oneAyah(body.ref), to = oneAyah(body.to);
    if (id === to) throw new UserError('Choose a different verse.');
    log.append('pair', { ayah: id, to: mushaf.ref(to), day });
    return { ok: true };
  }
  function spots() {
    const st = state();
    return {
      spots: troubleSpots(st).map((s, i) => ({ ...s, ref: mushaf.ref(s.id), name: mushaf.name(s.id), page: mushaf.page[s.id - 1], ...(i < 20 ? { cue: mushaf.cue(s.id), crop: crop(s.id) } : {}), notes: notesOn(st, mushaf, [s.id]) })),
      mixed: ownPairs(st, mushaf).slice(0, 10).map(m => ({ times: m.times, from: crop(m.from), to: crop(m.to), notes: notesOn(st, mushaf, [m.from, m.to]).filter(n => n.id === m.from ? !n.with || mushaf.resolve(n.with) === m.to : !n.with || mushaf.resolve(n.with) === m.from) })),
    };
  }
  // What went wrong in a passage just submitted, to say right once more. Not graded.
  function slipsOf(pid) {
    const st = state(), p = submitted(pid);
    return { title: mushaf.name(p.start), slips: p.graded.filter(id => reviewOf(p, id).rating === AGAIN).map(id => ({ id, ref: mushaf.ref(id), name: mushaf.name(id), cue: mushaf.cue(id), crop: crop(id), notes: notesOn(st, mushaf, [id]) })) };
  }
  function test(day) {
    const st = state(), ids = testPlaces(st, mushaf, day), ahead = st.cfg.test_ayahs;
    return { ahead, wanted: st.cfg.test_questions, last: testScore(st.tests.at(-1)) || null, questions: ids.map(id => ({ id, cue: crop(id), answer: Array.from({ length: ahead }, (_, k) => crop(id + k + 1)) })) };
  }
  function handInTest(body, day) {
    const st = state(), ahead = st.cfg.test_ayahs, asked = (body.asked || []).map(Number), missed = [...new Set((body.missed || []).map(Number))];
    if (!asked.length || asked.some(id => !st.scheduled[id - 1])) throw new UserError('nothing was asked');
    if (missed.some(m => !st.scheduled[m - 1] || !asked.some(id => m > id && m <= id + ahead))) throw new UserError('that ayah was not part of the test');
    log.append('test', { day, asked, ahead, missed });
    return testScore(state().tests.at(-1));
  }
  function backlog(day) {
    const { snap } = state(), { taken } = takenAndUsed(day), d = toDay(day);
    let lines = 0;
    for (let i = 0; i < mushaf.n; i++) if (snap.scheduled[i] && snap.due[i] <= d && !taken[i]) lines += snap.lengths[i];
    return lines / lpp();
  }
  const loads = (day, fresh = []) => {
    const st = state();
    if (fresh.length) return forecast(st.snap, st.cards, toDay(day), st.cfg, st.cfg.forecast_days, fresh);
    if (baseForecast?.day !== day) baseForecast = { day, load: forecast(st.snap, st.cards, toDay(day), st.cfg) };
    return baseForecast.load;
  };
  const dated = (load, day) => load.map((v, k) => ({ date: toIso(toDay(day) + k), pages: round(v, 2) }));

  function todayView(day) {
    if (!state().planned.has(day)) plan(day, false);
    const st = state(), late = p => (p.status === 'submitted' ? 1 : 0);
    const rows = [...st.passages.values()].filter(p => p.status !== 'dropped' && p.status !== 'covered' && !lapsed(p, day) && (p.date === day || (p.status === 'open' && p.date < day)))
      .sort((a, b) => late(a) - late(b) || (a.date < b.date ? -1 : a.date > b.date ? 1 : 0) || a.order - b.order);
    return {
      date: day, passages: rows.map(summary), budget_pages: st.cfg.daily_budget_pages,
      planned_pages: round(rows.filter(p => p.kind === 'review').reduce((t, p) => t + linesOf(p), 0) / lpp(), 2),
      backlog_pages: round(backlog(day), 2), in_schedule: st.scheduled.reduce((a, b) => a + b, 0), forecast: dated(loads(day), day),
    };
  }

  // Today with the run of days, for the phone app's first screen.
  function home(day) {
    const t = todayView(day), st = state(), open = t.passages.filter(p => p.status === 'open');
    // one left over from an earlier day counts as done today when it is
    t.passages.push(...[...st.passages.values()].filter(p => p.status === 'submitted' && p.finished === day && p.date !== day).map(summary));
    for (const p of open) p.slips = p.kind === 'add' ? 0 : slipsIn(st, p.start.id, p.end.id).length;
    if (st.cfg.agains_first) t.passages.sort((a, b) => (a.status !== 'open') - (b.status !== 'open') || !a.slips - !b.slips);  // even before what is left from earlier days
    const left = open.reduce((n, p) => n + p.pages_len, 0);
    // the next piece of new material, once there is room for it
    const offered = st.queue.length ? next(day) : null, offer = offered?.listed.length && offered.room.ok ? { ...offered.pieces[0], left: offered.left } : null;
    const s = streak(st, day), week = lastWeek(st, mushaf, day);
    return { ...t, offer, streak: s, run: runView(st, s), test: testDue(st, mushaf, day), pace: pace(), left_lines: open.reduce((n, p) => n + p.lines, 0), last_week: week && { from: week.from, days: week.days }, done: t.passages.length - open.length, left_pages: round(left, 2), left_length: left ? pagesText(left) : null };
  }
  function finish(pid, day) {
    const p = submitted(pid), t = home(day), left = t.passages.length - t.done;
    return { ...summary(p), ...finishFacts(state(), mushaf, p, day, { left, leftLength: t.left_length }), done: t.done, left, next: t.passages.find(x => x.status === 'open')?.id ?? null, next_lines: t.passages.find(x => x.status === 'open')?.lines ?? null, pace: t.pace, rest: [...state().passages.values()].find(r => r.of === pid && r.status === 'open') ? `${mushaf.ref(p.end + 1)}` : null, slips: tally(p).again };
  }

  // --------------------------------------------------------------- grading
  function cleanMarks(marks, allowed) {
    const out = {};
    for (const [k, v] of Object.entries(marks || {})) {
      if (!allowed.has(+k)) throw new UserError(`ayah ${k} is not graded in this passage`);
      const grade = v?.grade ?? 'good', name = typeof grade === 'number' ? NAME[grade] : grade;
      if (!GRADE[name]) throw new UserError(`grade must be Again, Hard or Good (got ${grade})`);
      if (v.error && !['stuck', 'skipped', 'jump'].includes(v.error)) throw new UserError(`unknown error type '${v.error}'`);
      const jump = mushaf.resolve(v?.jump);
      if (name === 'good') continue;
      out[+k] = GRADE[name] === AGAIN ? { grade: name, error: v.error || null, jump: jump ? mushaf.ref(jump) : null } : { grade: name };
    }
    return out;
  }
  function submit(pid, body, day) {
    const p = passage(pid), whole = p.end, upto = +(body.upto ?? p.draft?.upto ?? whole) || whole;
    if (p.status !== 'open') throw new UserError(p.status === 'submitted' ? 'this passage is already submitted' : 'this passage was dropped');
    if (!(upto >= p.start && upto <= limitOf(p))) throw new UserError('that ayah isn’t in this passage');
    const ids = gradable(p, upto).filter(id => id <= upto), said = marks => marks && Object.fromEntries(Object.entries(marks).filter(([id]) => +id <= upto));  // nothing after where they stopped is graded
    if (!ids.length) throw new UserError('nothing to grade: every ayah here is already in the schedule');
    if (p.kind !== 'add') { const st = state(); for (const id of ids) if (!st.scheduled[id - 1]) throw new UserError(`ayah ${id} is not in the schedule`); }
    const allowed = new Set(ids), self = 'self' in body ? body.self : p.draft.self;
    const partner = p.kind === 'add' ? null : 'partner' in body ? body.partner : p.draft.partner_done ? p.draft.partner : null;
    log.append('submit', { pid, kind: p.kind, date: p.date, start: p.start, end: upto, day, self: cleanMarks(said(self), allowed), partner: partner && cleanMarks(said(partner), allowed), ...(body.recorded > 0 ? { recorded: Math.round(body.recorded) } : {}) });
    if (upto < whole) log.append(p.kind === 'add' ? 'newadd' : 'pick', { day, start: upto + 1, end: whole, of: pid });  // the rest stays open for later
    return { id: pid, tally: tally(passage(pid)) };
  }
  const submitted = pid => {
    const p = passage(pid);
    if (p.status !== 'submitted') throw new UserError('only a submitted passage can be corrected or undone');
    return p;
  };
  function correct(pid, body) {
    const p = submitted(pid), allowed = new Set(p.graded), was = p.graded.map(id => JSON.stringify(facts(reviewOf(p, id))));
    const self = cleanMarks(body.self, allowed), partner = body.partner && p.kind !== 'add' ? cleanMarks(body.partner, allowed) : null;
    const changed = p.graded.filter((id, k) => JSON.stringify(facts(combine(id, self, partner))) !== was[k]).length;
    if (changed) log.append('correct', { target: p.submit, self, partner });
    return { id: pid, changed, tally: tally(passage(pid)) };
  }
  const facts = r => [r.rating, r.self.grade, r.partner?.grade ?? null, r.error, r.jump];
  function undo(pid, day) {
    const p = submitted(pid), n = p.graded.length;
    if (p.kind === 'add') for (const id of p.graded) {
      const list = state().history.get(id);
      if (list.at(-1).submit !== p.submit) throw new UserError('some of these ayahs have been reviewed since; remove them from the schedule instead');
    }
    const rest = [...state().passages.values()].find(r => r.of === pid && r.status === 'open');
    if (rest) { if (rest.alone) log.append('join', { apart: rest.id }); log.append('drop', { pid: rest.id }); }  // one passage again
    log.append('undo', { target: p.submit, day });
    return { id: pid, reopened: n };
  }

  // ---------------------------------------------------- adding, pausing, removing
  function addPreview(sel, day) {
    const [a, b] = mushaf.range(sel), st = state(), cfg = st.cfg, fresh = [];
    let already = 0, paused = 0, freshLines = 0;
    for (let id = a; id <= b; id++) {
      if (st.scheduled[id - 1]) already++; else if (st.paused[id - 1]) paused++; else { fresh.push(id); freshLines += mushaf.lengths[id - 1]; }
    }
    const base = loads(day), withNew = fresh.length ? loads(day, fresh) : base, budget = cfg.daily_budget_pages, warnings = [];
    const over = withNew.filter(v => v > budget + 1e-9).length;
    if (over) {
      const peak = withNew.indexOf(Math.max(...withNew));
      warnings.push(`Forecast load exceeds your ${g(budget)}-page daily budget on ${over} of the next ${withNew.length} days (peak ${withNew[peak].toFixed(1)} pages on ${toIso(toDay(day) + peak)}).`);
    }
    let week = 0, blocked = null;
    for (let i = 0; i < mushaf.n; i++) if (st.scheduled[i] && st.added[i] >= toDay(day) - 6) week += mushaf.lengths[i];
    week /= lpp();
    const freshPages = freshLines / lpp(), cap = cfg.new_pages_per_week_cap;
    if (cap && week + freshPages > cap + 1e-9) blocked = `Adding this would make ${(week + freshPages).toFixed(1)} new pages in 7 days; your cap is ${g(cap)} (change it in Settings).`;
    if (!fresh.length) blocked = paused ? 'The ayahs here that are not in the schedule are paused; resume them instead.' : 'Every ayah in this selection is already in the schedule.';
    const pages = [];
    for (let pg = mushaf.page[a - 1]; pg <= mushaf.page[b - 1]; pg++) {
      const info = mushaf.pageInfo(pg);
      info.ayahs = [];
      for (let id = info.first_ayah; id <= info.last_ayah; id++) info.ayahs.push({ id, rects: mushaf.rects[id - 1], in_schedule: !!st.scheduled[id - 1], selected: a <= id && id <= b });
      pages.push(info);
    }
    const ayahs = [];
    for (let id = a; id <= b; id++) ayahs.push({ id, ref: mushaf.ref(id), page: mushaf.page[id - 1], in_schedule: !!st.scheduled[id - 1] });
    return {
      start: mushaf.brief(a), end: mushaf.brief(b), ayahs, new_count: fresh.length, already, paused, new_pages: round(freshPages, 2), pages,
      forecast: dated(base, day).map((f, k) => ({ date: f.date, current: f.pages, with_new: round(withNew[k], 2) })),
      budget_pages: budget, added_last_7_days: round(week, 2), cap, warnings, blocked,
    };
  }
  // ---------------------------------------------------- new material lined up
  const piece = ([a, b]) => {
    const pages = mushaf.lines(a, b) / lpp(), s = mushaf.surahs[mushaf.surah[a - 1] - 1], whole = a === s.first_ayah && b === s.first_ayah + s.ayahs - 1;
    return { start: mushaf.brief(a), end: mushaf.brief(b), name: whole ? s.name : `${s.name} ${mushaf.ref(a)} to ${mushaf.no[b - 1]}`, surah: s.id, whole, ayahs: b - a + 1, pages: round(pages, 2), length: pagesText(pages) };
  };
  function roomFor([a, b], day) {
    const [begun] = openAdds();
    if (begun) return { ok: false, why: `You’ve started ${piece([begun.start, begun.end]).name}. It’s on Today, waiting to be graded.` };
    const st = state(), fresh = []; let week = 0;
    for (let id = a; id <= b; id++) if (!st.scheduled[id - 1] && !st.paused[id - 1]) fresh.push(id);
    for (let i = 0; i < mushaf.n; i++) if (st.scheduled[i] && st.added[i] >= toDay(day) - 6) week += mushaf.lengths[i];
    if (!st.planned.has(day)) plan(day, false);
    return room(state(), day, { onBreak: streak(state(), day).on_break, planned: takenAndUsed(day).used / lpp(), pages: fresh.reduce((t, id) => t + mushaf.lengths[id - 1], 0) / lpp(), week: week / lpp(), load: () => loads(day, fresh) });
  }
  function next(day) {
    const st = state(), u = upNext(st, mushaf), juz = u.pieces[0] && juzes(mushaf).find(([, a, b]) => u.pieces[0][0] >= a && u.pieces[0][0] <= b);
    return { starts: juz && !st.scheduled.subarray(juz[1] - 1, juz[2]).some(x => x) ? juz[0] : null, pieces: u.pieces.map(piece), listed: u.listed.map(piece), left: u.left, from: u.from, backwards: direction(st, mushaf) < 0, room: u.pieces.length ? roomFor(u.pieces[0], day) : null };
  }
  function lineUp(body) {
    const st = state(), items = [];
    for (const x of body.items || []) {
      const ranges = x.juz ? juzParts(st, mushaf, Math.min(30, Math.max(1, Math.trunc(+x.juz)))) : [mushaf.range(x)];
      for (const [a, b] of ranges) if (nextPiece(st, mushaf, [a, b]) && !items.some(([c, d]) => c <= a && b <= d)) items.push([a, b]);
    }
    if (JSON.stringify(items) !== JSON.stringify(st.queue)) log.append('queue', { v: 2, items });
    return { listed: items.map(piece) };
  }
  function goalView(day) {
    const st = state(), later = n => toIso(toDay(day) + n), all = [...Array(30).keys()].map(k => k + 1), open = all.filter(j => juzParts(st, mushaf, j).some(r => nextPiece(st, mushaf, r))), back = direction(st, mushaf) < 0, list = back ? [...open].reverse() : open, first = list.find(j => juzParts(st, mushaf, j).some(([a, b]) => { for (let id = a; id <= b; id++) if (st.scheduled[id - 1]) return true; return false; })) ?? list[0] ?? 30;
    return { goal: st.goal, name: st.goal ? goalName(st.goal) : null, from: first, to: Math.min(30, Math.max(1, first + (back ? -1 : 1))), tomorrow: later(1), ramadan: nextRamadan(day), month: later(30), quarter: later(91) };
  }
  function setGoal(body, day) {
    if (body.off) { if (state().goal) log.append('goal', { off: true }); return goalView(day); }
    const juz = [...new Set((body.juz || []).map(j => Math.trunc(+j)))].sort((a, b) => a - b);
    if (!juz.length || juz.some(j => !(j >= 1 && j <= 30))) throw new UserError('Choose at least one juz.');
    if (!/^\d{4}-\d\d-\d\d$/.test(body.by || '') || Number.isNaN(Date.parse(body.by)) || body.by <= day) throw new UserError('Choose a date after today.');
    log.append('goal', { juz, by: body.by });
    if (body.line_up) { const st = state(), mine = goalRanges(st, mushaf, { juz }).filter(r => nextPiece(st, mushaf, r)), rest = st.queue.filter(([a, b]) => !mine.some(([c, d]) => c <= a && b <= d)); log.append('queue', { v: 2, items: [...mine, ...rest] }); }
    return goalView(day);
  }
  const openAdds = () => [...state().passages.values()].filter(p => p.kind === 'add' && p.status === 'open');
  function add(sel, day) {
    const p = addPreview(sel, day);
    if (p.blocked) throw new UserError(p.blocked);
    const begun = sel.resume && openAdds().find(x => x.start === p.start.id && x.end === p.end.id);  // started before and not graded yet
    if (begun) return { passage_id: begun.id };
    return { passage_id: `add.${log.append('newadd', { day, start: p.start.id, end: p.end.id }).id}` };
  }
  function changeSchedule(body) {
    const [a, b] = mushaf.range(body), st = state(), { action } = body;
    if (!['pause', 'resume', 'remove'].includes(action)) throw new UserError('choose pause, resume or remove');
    let ayahs = 0;
    for (let i = a - 1; i < b; i++) ayahs += action === 'resume' ? st.paused[i] : st.scheduled[i] || (action === 'remove' && st.paused[i]) ? 1 : 0;
    if (!ayahs) throw new UserError(action === 'resume' ? 'none of these ayahs are paused' : 'none of these ayahs are in the schedule');
    const open = () => [...state().passages.values()].filter(p => p.status === 'open').length, before = open();
    log.append('schedule', { action, start: a, end: b });
    return { action, ayahs, dropped_passages: before - open() };
  }

  // -------------------------------------------------------- progress and reports
  function progress(day) {
    const st = state(), d = toDay(day), { snap, sched } = st, R = new Float64Array(mushaf.n);
    for (let i = 0; i < mushaf.n; i++) if (snap.scheduled[i]) R[i] = sched.recall(snap.s[i], d - snap.last[i]);
    const over = (a, b) => {
      let on = 0, all = 0, r = 0, due = 0, count = 0;
      for (let i = a - 1; i < b; i++) {
        const l = mushaf.lengths[i];
        all += l;
        if (snap.scheduled[i]) { on += l; r += R[i] * l; count++; if (snap.due[i] <= d) due++; }
      }
      return { on, all, r: on ? round(r / on, 4) : null, due, count };
    };
    const pages = [...mushaf.span].map(([page, [a, b]]) => { const x = over(a, b); return { page, r: x.r, share: x.on ? round(x.on / x.all, 3) : 0, due: x.due > 0 }; });
    const surahs = mushaf.surahs.map(s => ({ s, x: over(s.first_ayah, s.first_ayah + s.ayahs - 1) })).filter(({ x }) => x.on)
      .map(({ s, x }) => ({ surah: s.id, name: s.name, r: x.r, pages: round(x.on / lpp(), 2), due_ayahs: x.due, ayahs: x.count, of: s.ayahs }));
    const all = over(1, mushaf.n), recent = st.reviews.filter(r => !r.first && r.day > d - 30);
    return {
      date: day, pages, juz_start_pages: mushaf.juz.map(([s, a]) => mushaf.page[mushaf.id(s, a) - 1]),
      weakest_surahs: surahs.sort((a, b) => a.r - b.r).slice(0, 10), pages_in_schedule: round(all.on / lpp(), 1), ayahs_in_schedule: all.count,
      mean_r: all.r, backlog_pages: round(backlog(day), 2), reviews_30d: recent.length,
      pass_rate_30d: recent.length ? round(recent.filter(r => r.rating > AGAIN).length / recent.length, 4) : null,
      desired_retention: st.cfg.desired_retention,
    };
  }
  function calibration() {
    const { cfg, reviews } = state(), used = reviews.filter(r => r.predicted !== null && r.elapsed >= 1 && !r.test), edges = [0];
    for (let k = 0; cfg.calibration_min_r + k * cfg.calibration_bin_width <= 1 + 1e-9; k++) edges.push(round(cfg.calibration_min_r + k * cfg.calibration_bin_width, 6));
    if (edges.at(-1) < 1) edges.push(1);
    const stat = list => {
      if (!list.length) return { n: 0, mean_predicted: null, observed: null };
      return { n: list.length, mean_predicted: round(list.reduce((t, r) => t + r.predicted, 0) / list.length, 4), observed: round(list.filter(r => r.rating > AGAIN).length / list.length, 4) };
    };
    const bins = edges.slice(0, -1).map((lo, k) => {
      const hi = edges[k + 1];
      return { lo, hi, label: lo === 0 ? `< ${hi.toFixed(2)}` : `${lo.toFixed(2)}-${hi.toFixed(2)}`, ...stat(used.filter(r => r.predicted >= lo && (hi >= 1 ? r.predicted <= hi : r.predicted < hi))) };
    });
    const overall = stat(used), clip = x => Math.min(Math.max(x, 1e-6), 1 - 1e-6);
    overall.log_loss = used.length ? round(-used.reduce((t, r) => t + Math.log(r.rating > AGAIN ? clip(r.predicted) : 1 - clip(r.predicted)), 0) / used.length, 5) : null;
    const gap = overall.observed - overall.mean_predicted;
    const note = used.length < 100 || Math.abs(gap) <= 0.05 ? null : gap > 0
      ? 'Observed pass rates sit well above predicted: either revision before reciting is leaking into the self-attempt grades, or the parameters need refitting.'
      : 'Observed pass rates sit well below predicted: the parameters likely need refitting.';
    return { bins, overall, note, parameters: cfg.fsrs_parameters ? 'fitted' : 'library default', fit_reviews: used.length,
      min_reviews_for_refit: cfg.min_reviews_for_refit, fsrs_parameters: [...(cfg.fsrs_parameters || DEFAULT_PARAMETERS)] };
  }

  const RESCHEDULES = ['desired_retention', 'maximum_interval', 'fsrs_parameters', 'relearn_days'];
  function putConfig(body) {
    const clean = validate(body), before = state().cfg;
    const changed = Object.keys(clean).filter(k => JSON.stringify(clean[k]) !== JSON.stringify(before[k])).sort();
    if (changed.length) log.append('config', { changes: Object.fromEntries(changed.map(k => [k, clean[k]])) });
    return { config: state().cfg, changed, rebuilt_cards: changed.some(k => RESCHEDULES.includes(k)) ? state().history.size : 0 };
  }

  return {
    state, mushaf,
    day: dayNow,
    // answers like the server does; throws UserError where the server answers 400
    handle(path, { method = 'GET', body = {} } = {}) {
      const url = new URL(path, 'http://x'), q = Object.fromEntries(url.searchParams), day = q.date || body.date || dayNow();
      const [, , a, b, c] = url.pathname.split('/').map(decodeURIComponent), key = `${method} ${a}`;
      if (key === 'GET meta') {
        const cfg = state().cfg;
        return { today: day, surahs: mushaf.surahs, first_page: mushaf.firstPage, last_page: mushaf.lastPage, juz_starts: mushaf.juz, config: cfg, lines_per_page: cfg.lines_per_page };
      }
      if (key === 'GET ayah') return mushaf.brief(mushaf.resolve(q.ref));
      if (key === 'GET today') return todayView(day);
      if (key === 'GET home') return home(day);
      if (key === 'GET passages' && c === 'finish') return finish(b, day);
      if (key === 'GET overview') return overview(state(), mushaf, day);
      if (key === 'GET page') { mushaf.pageInfo(+b); return withNotes(place(state(), mushaf, day, { page: +b })); }
      if (key === 'GET surah') { mushaf.id(+b, 1); return withNotes(place(state(), mushaf, day, { surah: +b })); }
      if (key === 'POST recite') return pick(body, day);
      if (key === 'POST join') return joinOpen(body, day);
      if (key === 'GET next') return next(day);
      if (key === 'GET goal') return goalView(day);
      if (key === 'PUT goal') return setGoal(body, day);
      if (key === 'GET spots') return spots();
      if (key === 'GET test') return test(day);
      if (key === 'POST test') return handInTest(body, day);
      if (key === 'GET week') return lastWeek(state(), mushaf, day);
      if (key === 'GET run') return runView(state(), streak(state(), day));
      if (key === 'GET ayah-sheet') return ayahSheet(q.ref);
      if (key === 'GET crops') return String(q.refs || '').split(',').map(r => crop(oneAyah(r)));
      if (key === 'PUT note') return saveNote(body);
      if (key === 'POST pair') return savePair(body, day);
      if (key === 'PUT queue') return lineUp(body);
      if (key === 'POST break') {
        if (typeof body.on !== 'boolean') throw new UserError('say whether the break is on');
        if (streak(state(), day).on_break !== body.on) log.append('break', { on: body.on, day });
        return streak(state(), day);
      }
      if (key === 'PUT reminders') { log.append('reminders', { on: !!body.on, sub: body.on ? body.sub : null, tz: body.tz || null }); return { on: !!body.on }; }
      if (key === 'POST plan') return { planned: plan(day, !!body.extra) };
      if (key === 'GET passages' && !c) return detail(b);
      if (key === 'GET passages' && c === 'slips') return slipsOf(b);
      if (key === 'GET passages' && c === 'draft') { const p = passage(b); return { status: p.status, draft: p.status === 'open' ? p.draft : emptyDraft() }; }
      if (key === 'PUT passages') {
        const p = passage(b);
        if (p.status !== 'open') throw new UserError('this passage is already submitted');
        if (body.attempt && !['self', 'partner'].includes(body.attempt)) throw new UserError('attempt must be self or partner');
        const upto = 'upto' in body ? { upto: body.upto >= p.start && body.upto <= limitOf(p) && +body.upto !== p.end ? +body.upto : null } : {};
        log.draft(b, body.attempt || 'partner', { ...upto, ...(body.attempt ? { attempt: body.attempt, marks: body.marks || {} } : {}), ...(typeof body.partner_done === 'boolean' ? { partner_done: body.partner_done } : {}) });
        // marks change nothing but this passage's draft, so there is no need to work everything out again
        if (body.attempt) p.draft[body.attempt] = body.marks || {};
        if ('upto' in upto) { if (upto.upto) p.draft.upto = upto.upto; else delete p.draft.upto; }
        if (typeof body.partner_done === 'boolean') p.draft.partner_done = body.partner_done;
        version = log.version;
        return p.draft;
      }
      if (key === 'POST passages') {
        if (c === 'submit') return submit(b, body, day);
        if (c === 'heard') { const n = k => Math.max(0, Math.round(+body[k] * 10) / 10 || 0); passage(b); log.append('heard', { pid: b, day, ...Object.fromEntries(['seconds', 'took', 'followed', 'of', 'places', 'slips', 'fine', 'missed', 'filtered', 'jumps', 'jumped'].map(k => [k, n(k)])) }); return { ok: true }; }
        if (c === 'correct') return correct(b, body);
        if (c === 'undo') return undo(b, day);
        if (c === 'drop') { if (passage(b).status !== 'open') throw new UserError('only open passages can be dropped'); log.append('drop', { pid: b }); return { ok: true }; }
      }
      if (key === 'GET add') return addPreview(q, day);
      if (key === 'POST add') return add(body, day);
      if (key === 'POST schedule') return changeSchedule(body);
      if (key === 'GET progress') return progress(day);
      if (key === 'GET config') return state().cfg;
      if (key === 'GET heard') { const all = [...log.events()].filter(e => e.type === 'heard'), sum = k => all.reduce((t, e) => t + (e[k] || 0), 0); return { recordings: all.length, seconds: sum('seconds'), took: sum('took'), places: sum('places'), slips: sum('slips'), fine: sum('fine'), missed: sum('missed') }; }
      if (key === 'PUT config') return putConfig(body);
      if (key === 'GET reports') return calibration();
      throw new UserError(`no such request: ${method} ${path}`);
    },
  };
}
