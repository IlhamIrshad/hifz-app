// Passage picker: the run of consecutive scheduled ayahs that covers the most due material (hifz/picker.py).
// Arrays are in mushaf order; index i is ayah id i + 1.
export const EPS = 1e-9;

export function runs(mask) {
  const out = [];
  for (let i = 0; i < mask.length; i++) if (mask[i] && !(i && mask[i - 1])) {
    let e = i;
    while (e + 1 < mask.length && mask[e + 1]) e++;
    out.push([i, e]);
    i = e;
  }
  return out;
}

export function prefix(x) {
  const c = new Float64Array(x.length + 1);
  for (let i = 0; i < x.length; i++) c[i + 1] = c[i] + x[i];
  return c;
}

// L_min, except inside a run of scheduled ayahs that is shorter altogether: there the whole run is the passage.
export function runMinimums(scheduled, cumLines, minLines) {
  const out = new Float64Array(scheduled.length).fill(minLines);
  for (const [s, e] of runs(scheduled)) {
    const total = cumLines[e + 1] - cumLines[s];
    if (total < minLines) out.fill(total, s, e + 1);
  }
  return out;
}

// A passage may end at the last ayah of a page or a surah, or at the last scheduled ayah before an unscheduled one.
export function stoppingPoints(pages, surahs, scheduled) {
  const n = pages.length, out = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = i + 1 === n || pages[i + 1] !== pages[i] || surahs[i + 1] !== surahs[i] || (scheduled[i] && !scheduled[i + 1]) ? 1 : 0;
  }
  return out;
}

// The window with the largest weight; among equals the earliest end, then the earliest start.
export function bestWindow(w, cumLines, eligible, maxLines, minLines, endOk = null) {
  const n = w.length, cw = prefix(w), queue = new Int32Array(n + 1);
  let head = 0, tail = 0, next = 0, runStart = 0, lo = 0, best = null;
  for (let b = 0; b < n; b++) {
    if (!eligible[b]) { runStart = b + 1; head = tail = 0; next = b + 1; lo = Math.max(lo, b + 1); continue; }
    const end = cumLines[b + 1];
    while (cumLines[lo] < end - maxLines - EPS) lo++;
    if (lo < runStart) lo = runStart;
    if (next < lo) next = lo;
    while (next <= b && cumLines[next] <= end - minLines[b] + EPS) {
      while (tail > head && cw[queue[tail - 1]] > cw[next]) tail--;
      queue[tail++] = next++;
    }
    while (head < tail && queue[head] < lo) head++;
    if (head === tail || (endOk && !endOk[b])) continue;
    const a = queue[head], weight = cw[b + 1] - cw[a];
    if (!best || weight > best.weight) best = { start: a, end: b, weight };
  }
  if (best) best.lines = sum(cumLines, best.start, best.end);
  return best;
}

export const sum = (cum, a, b) => cum[b + 1] - cum[a];
