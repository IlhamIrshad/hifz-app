// Settings, their defaults and limits (hifz/config.py).
export class UserError extends Error {}

export const DEFAULTS = Object.freeze({
  desired_retention: 0.9, maximum_interval: 60, fsrs_parameters: null, enable_fuzzing: true, relearn_days: 1,
  relearn_bonus: 30, overdue_grace_days: 7, theta: 0.6, min_passage_lines: 7.5, budget_slack_lines: 2, lines_per_page: 15,
  budget_distribution: [{ pages: 0.5, p: 0.25 }, { pages: 1, p: 0.3 }, { pages: 2, p: 0.23 }, { pages: 5, p: 0.14 }, { pages: 10, p: 0.08 }],
  weight_noise: 0, end_at_page_or_surah: true, agains_first: true, daily_budget_pages: 5, new_pages_per_week_cap: null, day_starts_at_hour: 4,
  forecast_days: 30, min_reviews_for_refit: 512, calibration_bin_width: 0.05, calibration_min_r: 0.7,
  rest_day_every: 7, rest_days_max: 2, reminder_time: '17:30', last_call_time: '21:30',
  new_piece_pages: 1, new_pieces_per_day: 1,
  test_every_days: 7, test_questions: 5, test_ayahs: 3, run_goal: null, revise_when: null,
});

const RULES = {
  desired_retention: [0.7, 0.99], maximum_interval: [1, 36500, true], relearn_days: [1, 30, true], relearn_bonus: [0, 200],
  theta: [0, 1], min_passage_lines: [0.5, 150], budget_slack_lines: [0, 30], lines_per_page: [1, 30, true], weight_noise: [0, 5],
  daily_budget_pages: [0.5, 100], day_starts_at_hour: [0, 23, true], forecast_days: [7, 365, true],
  min_reviews_for_refit: [1, 1e7, true], calibration_bin_width: [0.01, 0.5], calibration_min_r: [0, 0.99],
  rest_day_every: [2, 60, true], rest_days_max: [0, 30, true],
  new_piece_pages: [0.5, 10], new_pieces_per_day: [1, 20, true],
  test_every_days: [1, 60, true], test_questions: [1, 20, true], test_ayahs: [1, 10, true],
};
const empty = v => v === null || v === undefined || v === '';

function clean(key, value) {
  if (key === 'enable_fuzzing' || key === 'end_at_page_or_surah' || key === 'agains_first') {
    if (typeof value !== 'boolean') throw new UserError(`${key} must be true or false`);
    return value;
  }
  if (key === 'overdue_grace_days') {
    if (empty(value)) return null;
    const v = Math.trunc(+value);
    if (!(v >= 0 && v <= 365)) throw new UserError('overdue_grace_days must be between 0 and 365, or empty');
    return v;
  }
  if (key === 'new_pages_per_week_cap') {
    if (empty(value) || +value === 0) return null;
    if (!(+value > 0)) throw new UserError('new_pages_per_week_cap must be positive or empty');
    return +value;
  }
  if (key === 'reminder_time' || key === 'last_call_time') {
    if (empty(value)) return null;
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) throw new UserError(`${key} must be a time like 17:30, or empty`);
    return value;
  }
  if (key === 'run_goal') {
    if (empty(value) || +value === 0) return null;
    const v = Math.trunc(+value);
    if (!(v >= 2 && v <= 3650)) throw new UserError('run_goal must be between 2 and 3650, or empty');
    return v;
  }
  if (key === 'revise_when') {
    if (empty(value)) return null;
    if (!['fajr', 'dhuhr', 'asr', 'maghrib', 'isha', 'bed'].includes(value)) throw new UserError('revise_when must be fajr, dhuhr, asr, maghrib, isha or bed, or empty');
    return value;
  }
  if (key === 'fsrs_parameters') {
    if (value === null) return null;
    if (!Array.isArray(value) || value.length !== 21 || !value.every(Number.isFinite)) throw new UserError('fsrs_parameters needs 21 numbers');
    return value.map(Number);
  }
  if (key === 'budget_distribution') {
    const items = (value || []).map(d => ({ pages: +d.pages, p: +d.p }));
    if (!items.length || items.some(d => !(d.pages > 0) || !(d.p >= 0))) throw new UserError('budget_distribution needs positive sizes and non-negative probabilities');
    const total = items.reduce((t, d) => t + d.p, 0);
    if (total <= 0) throw new UserError('budget_distribution probabilities must not all be zero');
    return items.map(d => ({ pages: d.pages, p: d.p / total }));
  }
  const [lo, hi, whole] = RULES[key], v = empty(value) ? NaN : whole ? Math.trunc(+value) : +value;
  if (Number.isNaN(v)) throw new UserError(`${key} must be a number`);
  if (v < lo || v > hi) throw new UserError(`${key} must be between ${lo} and ${hi}`);
  return v;
}

export function validate(changes) {
  const out = {};
  for (const [k, v] of Object.entries(changes)) {
    if (!(k in DEFAULTS)) throw new UserError(`unknown setting: ${k}`);
    out[k] = clean(k, v);
  }
  return out;
}
