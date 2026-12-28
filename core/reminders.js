// When to send a reminder and what it says. Used by the job that sends them and, for the wording, by the app.
import { toDay } from './days.js';
import { plural, slipsIn } from './streak.js';
import { WHEN } from './checks.js';

const EARLY = 10;    // minutes: the job runs every half hour, so one due in a few minutes goes out now
const TOO_LATE = 150; // minutes: a reminder held up for longer than this is dropped
export const LINK_LOST = 2 * 86400e3;  // ms: an iPhone asks for a check every day, so after this long without one something is wrong

const upper = s => s[0].toUpperCase() + s.slice(1);
const minutesOf = t => +t.slice(0, 2) * 60 + +t.slice(3);

// The app's day and the minutes since it began, on a clock somewhere else in the world.
export function clockIn(tz, startsAt, now = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(now).map(x => [x.type, x.value]));
  const local = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour - startsAt, +p.minute), day = new Date(local).toISOString();
  return { day: day.slice(0, 10), minutes: minutesOf(day.slice(11, 16)) };
}

// 'first', 'last' or null. `sent` lists what has gone out today. Nothing once the day is done, or on a break.
export function dueReminder(st, streak, { minutes, sent = [] }) {
  const { cfg } = st, since = t => (minutesOf(t) - cfg.day_starts_at_hour * 60 + 1440) % 1440;
  if (streak.done || streak.on_break || !st.history.size || sent.includes('last')) return null;
  const late = t => { const by = minutes - since(t); return by >= -EARLY && by <= TOO_LATE; };
  if (cfg.last_call_time && late(cfg.last_call_time)) return 'last';
  if (cfg.reminder_time && late(cfg.reminder_time) && !sent.includes('first')) return 'first';
  return null;
}

// "Al-Humazah to An-Nas" for whole surahs, otherwise where it starts.
export function passageName(p) {
  if (p.start.ayah !== 1 || p.stop.kind !== 'surah') return `${p.start.name} ${p.start.surah}:${p.start.ayah}`;
  return p.start.surah === p.end.surah ? p.start.name : `${p.start.name} to ${p.end.name}`;
}
const startOf = p => (p.cue.kind === 'surah' ? 'from its start' : `starting after ${p.cue.ayah.surah}:${p.cue.ayah.ayah}`);
const hour = h => (h === 0 ? 'midnight' : h === 12 ? 'noon' : h < 12 ? `${h} am` : `${h - 12} pm`);

// 17:30 -> "5:30 pm"
export const clockWords = t => { const h = +t.slice(0, 2), m = t.slice(3, 5); return `${h % 12 || 12}${m === '00' ? '' : `:${m}`} ${h < 12 ? 'am' : 'pm'}`; };
export const reminderTimes = cfg => [cfg.reminder_time, cfg.last_call_time].filter(Boolean);

// The answer to the first check an iPhone's Shortcuts app starts, so that whoever set it up can see that it works.
export function linkedWords(cfg) {
  const times = reminderTimes(cfg).map(clockWords);
  return { title: 'Your iPhone can start reminders', body: times.length ? `Now have Shortcuts run it at ${times.join(' and ')}. You won’t get one on days you have already revised.` : 'Choose a time for them in Hifz, under Settings.' };
}

// The wording changes from day to day, and only ever says what is true today.
export function reminderWords(home, st, which) {
  const { streak: s, date } = home, open = home.passages.filter(p => p.status === 'open'), turn = toDay(date), until = `You have until ${hour(st.cfg.day_starts_at_hour)}`;
  const next = s.days ? `It makes ${s.days + 1} days in a row.` : s.longest ? 'It starts a new run.' : 'It starts your first run.';
  if (!open.length) return { title: 'Nothing is due today', body: s.days ? `Open Hifz to keep your ${plural(s.days, 'day')}, or recite an extra passage.` : 'An extra passage would start a run.' };
  if (which === 'last') {
    const p = open.reduce((a, b) => (b.lines < a.lines ? b : a)), name = passageName(p);
    if (!s.days) return { title: `${upper(p.stop.length)} starts a new run`, body: `${name}. ${until}.` };
    const lines = [
      { title: `${upper(p.stop.length)} keeps your ${plural(s.days, 'day')}`, body: `${name}. ${until}.` },
      { title: `Still time for ${name}`, body: `${upper(p.stop.length)}, ${startOf(p)}. ${until}.` },
      s.rest_days && { title: `${upper(p.stop.length)} before you sleep?`, body: `${name}, until ${hour(st.cfg.day_starts_at_hour)}. If not, a rest day covers it.` },
    ].filter(Boolean);
    return lines[turn % lines.length];
  }
  const p = open[0], slips = open.flatMap(x => (x.kind === 'add' ? [] : slipsIn(st, x.start.id, x.end.id))), first = slips.length && home.ref(slips[0]);
  const lines = [
    { title: `${p.start.name} is next`, body: `${upper(p.stop.length)}, ${startOf(p)}. ${next}` },
    slips.length && { title: `${plural(slips.length, 'slip')} to repair`, body: `${slips.length === 1 ? `${first} went wrong last time` : `Starting with ${first}`}. ${next}` },
    { title: `${plural(open.length, 'passage')} today`, body: `${upper(home.left_length)} in all. Start with ${passageName(p)}, ${p.stop.length}.` },
    s.to_next_rest && s.to_next_rest <= 3 && { title: s.to_next_rest === 1 ? 'Today earns you a rest day' : `${plural(s.to_next_rest, 'day')} to a rest day`, body: `${passageName(p)} is next, ${p.stop.length}.` },
    s.days && s.longest > s.days && s.longest - s.days < 3 && { title: s.longest - s.days === 1 ? 'Tomorrow could be a new record' : 'Close to your longest run', body: `Your best is ${plural(s.longest, 'day')}. ${passageName(p)} is next, ${p.stop.length}.` },
  ].filter(Boolean), line = lines[turn % lines.length], when = WHEN[st.cfg.revise_when];
  return when ? { ...line, title: `${upper(when)}: ${p.start.name}` } : line;  // the moment they chose themselves
}
