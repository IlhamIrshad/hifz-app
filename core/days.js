// The scheduler works in whole days: ISO dates outside, day numbers (days since 1970) inside.
export const toDay = iso => Math.round(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 864e5);
export const toIso = day => new Date(day * 864e5).toISOString().slice(0, 10);

// "Today" rolls over at a local hour (4 am by default), so revision after midnight counts for the day before.
export function todayIso(cfg, now = new Date()) {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours() - cfg.day_starts_at_hour, now.getMinutes());
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
