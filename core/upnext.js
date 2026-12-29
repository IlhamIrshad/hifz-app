// New material: what comes next, the list the person has lined up, and whether there is room for more.
import { juzes } from './streak.js';

const fresh = (st, id, also) => !st.scheduled[id - 1] && !st.paused[id - 1] && !also?.has(id);
const surahOf = (mushaf, id) => mushaf.surahs[mushaf.surah[id - 1] - 1];
const lastOf = s => s.first_ayah + s.ayahs - 1;

// The next piece of a stretch: a whole short surah, or else about a page, ending at the end of a page or surah.
export function nextPiece(st, mushaf, [a, b], also = null) {
  let start = a; while (start <= b && !fresh(st, start, also)) start++;
  if (start > b) return null;
  const { cfg } = st, size = cfg.new_piece_pages * cfg.lines_per_page, stop = Math.min(b, lastOf(surahOf(mushaf, start)));
  let run = start; while (run < stop && fresh(st, run + 1, also)) run++;
  if (mushaf.lines(start, run) <= size * 1.5) return [start, run];
  let end = Math.min(run, mushaf.span.get(mushaf.page[start - 1])[1]);
  while (end < run && mushaf.lines(start, end) < size / 2) end = Math.min(run, mushaf.span.get(mushaf.page[end])[1]);
  return mushaf.lines(end + 1, run) < size / 2 && end < run ? [start, run] : [start, end];
}

const added = st => [...st.passages.values()].filter(p => p.kind === 'add' && p.status === 'submitted');
const juzOf = (mushaf, id) => juzes(mushaf).find(([, a, b]) => id >= a && id <= b)[0];
// Which way someone is going, judged by what surrounds the last thing they added: 1 forwards, -1 backwards, 0 no telling.
function heading(k, had, before) {
  if (had(k + 1) && !had(k - 1)) return -1;
  if (had(k - 1) && !had(k + 1)) return 1;
  return before ? Math.sign(k - before) : 0;
}
// From juz to juz. Many people start with juz 30 and work backwards; there is nothing after it either.
export function direction(st, mushaf) {
  const adds = added(st), last = adds.at(-1), k = last ? juzOf(mushaf, last.start) : 30;
  if (k === 30) return -1;
  const before = adds.map(p => juzOf(mushaf, p.start)).findLast(j => j !== k), any = j => { const z = juzes(mushaf)[j - 1]; if (z) for (let id = z[1]; id <= z[2]; id++) if (st.scheduled[id - 1]) return true; return false; };
  return heading(k, any, before) || 1;
}
// Within a juz the surahs run from its beginning. Juz 30 alone is often learnt from its short surahs back.
function fromTheEnd(st, mushaf, n) {
  if (n !== 30) return false;
  const adds = added(st).map(p => mushaf.surah[p.start - 1]).filter(s => s >= 78), s = adds.at(-1);
  return !s || (heading(s, k => k >= 1 && k <= 114 && st.scheduled[mushaf.surahs[k - 1].first_ayah - 1], adds.findLast(x => x !== s)) || -1) < 0;
}
// Where the person seems to be heading: the rest of the surah last added to, the rest of its juz, then the juz beyond it.
function onward(st, mushaf) {
  const last = added(st).at(-1), dir = direction(st, mushaf), k = last ? juzOf(mushaf, last.start) : 30, s = last && surahOf(mushaf, last.start), all = [...Array(30).keys()].map(i => i + 1);
  const beyond = all.filter(j => (j - k) * dir > 0).sort((a, b) => (a - b) * dir), behind = all.filter(j => (j - k) * dir < 0).sort((a, b) => (b - a) * dir);
  const parts = juzParts(st, mushaf, k), here = s ? parts.filter(r => r[0] <= last.start && last.start <= r[1]) : [], past = s && fromTheEnd(st, mushaf, k) ? parts.filter(r => r[0] < last.start) : [];  // working back from the end, gaps come last
  return { from: s?.name ?? null, ranges: [...here, ...past, ...parts, ...[...beyond, ...behind].flatMap(j => juzParts(st, mushaf, j))] };
}

// A juz, surah by surah, in the order to add them.
export function juzParts(st, mushaf, n) {
  const [, a, b] = juzes(mushaf)[n - 1], parts = [];
  for (const s of mushaf.surahs) { const x = Math.max(a, s.first_ayah), y = Math.min(b, lastOf(s)); if (x <= y) parts.push([x, y]); }
  return fromTheEnd(st, mushaf, n) ? parts.reverse() : parts;
}
// A list made before 29 December 2026 had every juz lined up from its end. Only juz 30 stays that way; a juz someone has put in
// an order of their own is left alone.
export function fromTheStart(items, mushaf) {
  const out = [...items]; let i = 0;
  while (i < out.length) {
    const k = juzOf(mushaf, out[i][0]); let j = i + 1; while (j < out.length && juzOf(mushaf, out[j][0]) === k && out[j][1] < out[j - 1][0]) j++;
    if (k !== 30 && j - i > 1 && !out.some((r, n) => (n < i || n >= j) && juzOf(mushaf, r[0]) === k)) out.splice(i, j - i, ...out.slice(i, j).reverse());
    i = j;
  }
  return out;
}

// The next `most` pieces of the list, or of where they are heading when nothing is lined up.
export function upNext(st, mushaf, most = 5) {
  const listed = st.queue.filter(([a, b]) => nextPiece(st, mushaf, [a, b])), way = listed.length ? null : onward(st, mushaf), also = new Set(), pieces = [];
  let left = 0;
  for (const range of listed.length ? listed : way.ranges) {
    for (let p; (p = nextPiece(st, mushaf, range, also));) {
      if (pieces.length >= most && !listed.length) break;
      left++; if (pieces.length < most) pieces.push(p);
      for (let id = p[0]; id <= p[1]; id++) also.add(id);
    }
    if (pieces.length >= most && !listed.length) break;
  }
  return { listed, pieces, left: listed.length ? left : 0, from: way?.from ?? null };
}

// Is there room for this piece today? `load` is the forecast with it added, in pages a day.
export function room(st, day, { onBreak, planned, pages, week, load }) {
  const { cfg } = st, today = [...st.passages.values()].filter(p => p.kind === 'add' && p.status === 'submitted' && p.finished === day).length;
  if (onBreak) return { ok: false, why: 'You’re on a break.' };
  if (today >= cfg.new_pieces_per_day) return { ok: false, why: 'You’ve added something today. The next piece comes tomorrow if there is room.' };
  if (cfg.new_pages_per_week_cap && week + pages > cfg.new_pages_per_week_cap + 1e-9) return { ok: false, why: `It would pass your ${cfg.new_pages_per_week_cap} new pages a week.` };
  if (planned + pages > cfg.daily_budget_pages + 1e-9) return { ok: false, why: 'Today is already full.' };
  if (load().some(v => v > cfg.daily_budget_pages + 1e-9)) return { ok: false, why: 'The next few weeks are full enough for now. It waits until there is room.' };
  return { ok: true, why: '' };
}
