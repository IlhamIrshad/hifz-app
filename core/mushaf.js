// The mushaf's geometry, from mushaf.json: ayahs in order (index i is ayah id i + 1), pages, surahs, juz.
import { UserError } from './config.js';
import { prefix } from './picker.js';

const JUZ = [[1, 1], [2, 142], [2, 253], [3, 93], [4, 24], [4, 148], [5, 82], [6, 111], [7, 88], [8, 41], [9, 93], [11, 6], [12, 53],
  [15, 1], [17, 1], [18, 75], [21, 1], [23, 1], [25, 21], [27, 56], [29, 46], [33, 31], [36, 28], [39, 32], [41, 47], [46, 1],
  [51, 31], [58, 1], [67, 1], [78, 1]];

export class Mushaf {
  constructor(m) {
    this.n = m.lines.length;
    this.lengths = m.lines; this.cum = prefix(m.lines); this.page = m.page; this.rects = m.rects;
    this.surah = new Uint8Array(this.n); this.no = new Uint16Array(this.n);
    this.surahs = [];
    let i = 0;
    m.surahs.forEach(([name, count], k) => {
      this.surahs.push({ id: k + 1, name, ayahs: count, start_page: m.page[i], first_ayah: i + 1 });
      for (let a = 1; a <= count; a++, i++) { this.surah[i] = k + 1; this.no[i] = a; }
    });
    this.sizes = new Map(m.page_sizes.map(([p, w, h]) => [p, { width: w, height: h }]));
    this.span = new Map();
    m.page.forEach((p, k) => { const s = this.span.get(p); if (s) s[1] = k + 1; else this.span.set(p, [k + 1, k + 1]); });
    this.juz = JUZ;
    this.firstPage = m.page[0]; this.lastPage = m.page[this.n - 1];
  }
  id(surah, ayah) {
    const s = this.surahs[surah - 1];
    if (!s || !(ayah >= 1 && ayah <= s.ayahs)) throw new UserError(`${surah}:${ayah} is not an ayah`);
    return s.first_ayah + ayah - 1;
  }
  resolve(ref) {
    if (ref === null || ref === undefined || ref === '') return null;
    const m = /^(\d+):(\d+)$/.exec(String(ref).replace(/\s/g, ''));
    if (!m) throw new UserError(`write ayah references as surah:ayah, e.g. 2:255 (got '${ref}')`);
    return this.id(+m[1], +m[2]);
  }
  ref(id) { return `${this.surah[id - 1]}:${this.no[id - 1]}`; }
  name(id) { return this.surahs[this.surah[id - 1] - 1].name; }
  brief(id) { return { id, surah: this.surah[id - 1], ayah: this.no[id - 1], page: this.page[id - 1], name: this.name(id), ref: this.ref(id) }; }
  full(id) { return { ...this.brief(id), rects: this.rects[id - 1], lines: this.lengths[id - 1] }; }
  pageInfo(p) {
    const size = this.sizes.get(p);
    if (!size) throw new UserError(`page ${p} is not in the mushaf (2-611)`);
    const [first, last] = this.span.get(p);
    return { page: p, ...size, image: `pages/p${String(p).padStart(3, '0')}.webp`, first_ayah: first, last_ayah: last };
  }
  range({ page, start, end }) {
    if (page !== null && page !== undefined && page !== '') return this.span.get(this.pageInfo(+page).page);
    const a = this.resolve(start), b = this.resolve(end);
    if (a === null || b === null) throw new UserError('choose a page, or a range from surah:ayah to surah:ayah');
    if (a > b) throw new UserError('the range must run forwards in the mushaf');
    return [a, b];
  }
  lines(a, b) { return this.cum[b] - this.cum[a - 1]; }

  // Where to stop, said the way a reciter would.
  stop(end, lines, linesPerPage) {
    const i = end - 1, last = end === this.n, page = this.page[i], name = this.name(end);
    const surahEnd = last || this.surah[i + 1] !== this.surah[i], pageEnd = last || this.page[i + 1] !== page;
    const halves = Math.max(1, halfEven(lines / linesPerPage * 2)), whole = Math.floor(halves / 2);
    const length = whole ? `${whole}${halves % 2 ? '½' : ''} page${halves === 2 ? '' : 's'}` : 'half a page';
    if (surahEnd) return { kind: 'surah', text: `the end of ${name}`, where: pageEnd ? `end of page ${page}` : `page ${page}`, short: `end of ${name}`, length, page };
    if (pageEnd) return { kind: 'page', text: `the end of page ${page}`, where: null, short: `end of p. ${page}`, length, page };
    return { kind: 'ayah', text: `${name} ${this.ref(end)}`, where: `page ${page}`, short: this.ref(end), length, page };
  }
  cue(start) {
    if (this.no[start - 1] === 1) return { kind: 'surah', surah: this.surah[start - 1], name: this.name(start) };
    return { kind: 'ayah', ayah: this.full(start - 1), page: this.pageInfo(this.page[start - 2]) };
  }
}
const halfEven = x => { const f = Math.floor(x), r = x - f; return r > 0.5 || (r === 0.5 && f % 2) ? f + 1 : f; };
