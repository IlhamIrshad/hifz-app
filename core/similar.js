// Verses easily mistaken for one another. `table` is app/data/similar.json: for each ayah, [other, score, why, ...].
// Similarity is a matter of opinion, so these are only suggestions, in an order that fits this person.
export const WHY = { own: 'you’ve mixed these up before', w: 'almost the same words', l: 'often mixed up', s: 'similar words', h: 'sounds alike', b: 'follows a similar ayah', next: 'the next ayah' };
const KNOWN = 1.5, SAME_SURAH = 1.15, OWN = 500, LEAST = 60, CLOSE = 90;  // scores are hundredths

// How alike the table says two verses are, in hundredths: 0 when it doesn't pair them.
export const alike = table => (a, b) => { const look = (x, y) => { const r = table[x - 1] || []; for (let k = 0; k < r.length; k += 3) if (r[k] === y) return r[k + 1]; return 0; }; return Math.max(look(a, b), look(b, a)); };

// Every pair this person has mixed up: from their marks, and from what they added later.
export function ownPairs(st, mushaf) {
  const pairs = new Map(), add = (from, ref, day) => { const to = mushaf.resolve(ref); if (!to || to === from) return; const k = `${from}-${to}`, x = pairs.get(k) || { from, to, times: 0, last: '' }; x.times++; if (day > x.last) x.last = day; pairs.set(k, x); };
  for (const [id, h] of st.history) for (const r of h) if (r.jump) add(id, r.jump, r.date);
  for (const p of st.pairs) add(p.ayah, p.to, p.day);
  return [...pairs.values()].sort((a, b) => b.times - a.times || (a.last < b.last ? 1 : a.last > b.last ? -1 : 0) || a.from - b.from);
}

// Likely places someone went instead of `id`: verses already in their schedule count for more, their own mix-ups for most.
export function suggestions(st, mushaf, table, id, most = 5) {
  const found = new Map(), row = table[id - 1] || [], put = (to, score, why) => { const x = found.get(to); if (!x || score > x.score) found.set(to, { id: to, score, why: x && x.score > OWN ? x.why : why }); };
  for (let k = 0; k < row.length; k += 3) put(row[k], row[k + 1] * (st.scheduled[row[k] - 1] ? KNOWN : 1) * (mushaf.surah[row[k] - 1] === mushaf.surah[id - 1] ? SAME_SURAH : 1), row[k + 2]);
  for (const p of ownPairs(st, mushaf)) { if (p.from === id) put(p.to, OWN + 100 * p.times, 'own'); else if (p.to === id) put(p.from, OWN + 50 * p.times, 'own'); }
  const list = [...found.values()].filter(x => x.score >= LEAST).sort((a, b) => b.score - a.score || Math.abs(a.id - id) - Math.abs(b.id - id)).slice(0, most);
  if (list.length < 3 && id < mushaf.n && mushaf.surah[id] === mushaf.surah[id - 1] && !list.some(x => x.id === id + 1)) list.push({ id: id + 1, score: 0, why: 'next' });
  return { close: list.some(x => x.score >= CLOSE), list: list.map(x => ({ id: x.id, ref: mushaf.ref(x.id), name: mushaf.name(x.id), why: WHY[x.why], known: !!st.scheduled[x.id - 1] })) };
}

// Notes on ayahs. One about a pair shows on both.
export function notesOn(st, mushaf, ids) {
  const wanted = new Set(ids), out = [];
  for (const [ayah, n] of st.notes) { const other = n.with ? mushaf.resolve(n.with) : null; if (wanted.has(ayah) || (other && wanted.has(other))) out.push({ id: ayah, ref: mushaf.ref(ayah), name: mushaf.name(ayah), text: n.text, with: n.with || null }); }
  return out.sort((a, b) => a.id - b.id);
}
