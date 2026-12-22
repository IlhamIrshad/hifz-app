// FSRS-6 as py-fsrs 6.3 computes it, with this app's settings: whole days, one (re)learning step, and
// repeatable interval fuzz. A card is {state, step, s, d, due, last}; due and last are day numbers.
import { unit } from './repeatable.js';
import { toIso } from './days.js';

export const AGAIN = 1, HARD = 2, GOOD = 3;
export const LEARNING = 1, REVIEW = 2, RELEARNING = 3;
export const DEFAULT_PARAMETERS = [0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796,
  1.4835, 0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542];
export const LOWER = [0.001, 0.001, 0.001, 0.001, 1, 0.001, 0.001, 0.001, 0, 0, 0.001, 0.001, 0.001, 0.001, 0, 0, 1, 0, 0, 0, 0.1];
export const UPPER = [100, 100, 100, 100, 10, 4, 4, 0.75, 4.5, 0.8, 3.5, 5, 0.25, 0.9, 4, 1, 6, 2, 2, 0.8, 0.8];
const S_MIN = 0.001;
const FUZZ = [[2.5, 7, 0.15], [7, 20, 0.1], [20, Infinity, 0.05]];

// Python's round(): halves go to the even number.
export function round(x) {
  const f = Math.floor(x), r = x - f;
  return r > 0.5 || (r === 0.5 && f % 2 !== 0) ? f + 1 : f;
}
const clampD = d => Math.min(Math.max(d, 1), 10);

export function fuzzedDays(days, maximum, u) {
  if (days < 2.5) return days;
  let delta = 1;
  for (const [a, b, k] of FUZZ) delta += k * Math.max(Math.min(days, b) - a, 0);
  const hi = Math.min(round(days + delta), maximum);
  const lo = Math.min(Math.max(2, round(days - delta)), hi);
  return Math.min(Math.floor(u * (hi - lo + 1)) + lo, maximum);
}

export class Scheduler {
  constructor(cfg, { fuzz = cfg.enable_fuzzing, parameters = cfg.fsrs_parameters } = {}) {
    this.w = parameters || DEFAULT_PARAMETERS;
    this.retention = cfg.desired_retention;
    this.maximum = cfg.maximum_interval;
    this.step = cfg.relearn_days;
    this.fuzz = fuzz;
    this.decay = -this.w[20];
    this.factor = 0.9 ** (1 / this.decay) - 1;
  }

  recall(s, elapsed) { return (1 + this.factor * Math.max(elapsed, 0) / s) ** this.decay; }

  interval(s) {
    const days = round((s / this.factor) * (this.retention ** (1 / this.decay) - 1));
    return Math.min(Math.max(days, 1), this.maximum);
  }

  firstDifficulty(rating) { return this.w[4] - Math.exp(this.w[5] * (rating - 1)) + 1; }

  nextDifficulty(d, rating) {
    const w = this.w, delta = -(w[6] * (rating - 3));
    return clampD(w[7] * this.firstDifficulty(4) + (1 - w[7]) * (d + (10 - d) * delta / 9));
  }

  nextStability(d, s, r, rating) {
    const w = this.w;
    let out;
    if (rating === AGAIN) {
      out = Math.min(w[11] * d ** -w[12] * ((s + 1) ** w[13] - 1) * Math.exp((1 - r) * w[14]), s / Math.exp(w[17] * w[18]));
    } else {
      out = s * (1 + Math.exp(w[8]) * (11 - d) * s ** -w[9] * (Math.exp((1 - r) * w[10]) - 1) * (rating === HARD ? w[15] : 1));
    }
    return Math.max(out, S_MIN);
  }

  sameDayStability(s, rating) {
    const w = this.w;
    let grow = Math.exp(w[17] * (rating - 3 + w[18])) * s ** -w[19];
    if (rating >= HARD) grow = Math.max(grow, 1);
    return Math.max(s * grow, S_MIN);
  }

  // card null = the ayah's first review
  review(card, rating, day, ayahId) {
    const c = card ? { ...card } : { state: LEARNING, step: 0, s: null, d: null, due: day, last: null };
    if (c.s === null) {
      c.s = Math.max(this.w[rating - 1], S_MIN);
      c.d = clampD(this.firstDifficulty(rating));
    } else {
      const elapsed = day - c.last;
      c.s = elapsed < 1 ? this.sameDayStability(c.s, rating) : this.nextStability(c.d, c.s, this.recall(c.s, elapsed), rating);
      c.d = this.nextDifficulty(c.d, rating);
    }
    let days;
    if (rating === AGAIN) {
      if (c.state === REVIEW) c.state = RELEARNING;
      c.step = 0;
      days = this.step;
    } else if (rating === HARD && c.state !== REVIEW) {
      days = this.step * 1.5;  // still in its (re)learning step
    } else {
      c.state = REVIEW; c.step = null;
      days = this.interval(c.s);
      if (this.fuzz) days = fuzzedDays(days, this.maximum, unit(`${ayahId}:${toIso(day)}`));
    }
    c.due = day + Math.floor(days + 0.5);  // reviews count from noon, so half a day more is the next date
    c.last = day;
    return c;
  }
}
