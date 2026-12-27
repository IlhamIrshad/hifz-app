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

// Forwards or backwards through the mushaf, judged by what surrounds the last thing added.
export function direction(st, mushaf) {
  const adds = [...st.passages.values()].filter(p => p.kind === 'add' && p.status === 'submitted'), last = adds.at(-1);
  if (!last) return -1;
  const s = mushaf.surah[last.start - 1], on = k => k >= 1 && k <= 114 && st.scheduled[mushaf.surahs[k - 1].first_ayah - 1];
  if (on(s + 1) && !on(s - 1)) return -1;
  if (on(s - 1) && !on(s + 1)) return 1;
  const other = adds.findLast(p => mushaf.surah[p.start - 1] !== s);
  return other ? (last.start < other.start ? -1 : 1) : s >= 67 ? -1 : 1;
}
// Where the person seems to be heading: the rest of the surah last added to, then the surahs beyond it.
function onward(st, mushaf) {
  const last = [...st.passages.values()].filter(p => p.kind === 'add' && p.status === 'submitted').at(-1), dir = direction(st, mushaf);
  const from = last ? mushaf.surah[last.start - 1] : dir < 0 ? 114 : 1, out = [];
  for (let k = from; k >= 1 && k <= 114; k += dir) { const s = mushaf.surahs[k - 1]; out.push([s.first_ayah, lastOf(s)]); }
  return { from: last ? mushaf.surahs[from - 1].name : null, ranges: out };
}

// A juz, surah by surah, in the order the person is going.
export function juzParts(st, mushaf, n) {
  const [, a, b] = juzes(mushaf)[n - 1], parts = [];
  for (const s of mushaf.surahs) { const x = Math.max(a, s.first_ayah), y = Math.min(b, lastOf(s)); if (x <= y) parts.push([x, y]); }
  return direction(st, mushaf) < 0 ? parts.reverse() : parts;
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
