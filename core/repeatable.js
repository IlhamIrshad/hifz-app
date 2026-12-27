// Repeatable randomness: the same key gives the same numbers on every device (and in hifz/repeatable.py).

export function hash32(key) {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 0x01000193);
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

export const unit = key => hash32(key) / 4294967296;

export class KeyedRandom {
  constructor(key) { this.key = key; this.n = 0; }
  copy() { return Object.assign(new KeyedRandom(this.key), { n: this.n }); }  // the same numbers again from here
  choice(values, p) {
    const u = unit(`${this.key}:${++this.n}`);
    let total = 0;
    for (let i = 0; i < values.length; i++) { total += p[i]; if (u < total) return values[i]; }
    return values[values.length - 1];
  }
  normal(mean, sd, size) {
    const k = ++this.n, out = new Float64Array(size);
    for (let i = 0; i < size; i++) {
      const u = unit(`${this.key}:${k}:${i}:a`), v = unit(`${this.key}:${k}:${i}:b`);
      out[i] = mean + sd * Math.sqrt(-2 * Math.log(1 - u)) * Math.cos(2 * Math.PI * v);
    }
    return out;
  }
}
