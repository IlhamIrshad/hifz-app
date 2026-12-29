// Today: the run of days, how far through the day's passages you are, and one button for the next one.
import { api, el, fill, fmtDate, fmtPages, labelOf, toast } from '../util.js';
import { canRecord, tidy } from '../recorder.js';
import { joinTouching } from '../join.js';
import { tidyHeard } from '../listener.js';
import { weekSeen } from './checks.js';
import { inARow, star, weekRow } from '../star.js';
import { reciteNew } from './choose.js';
import { passageName } from '../../core/reminders.js';
import { pagesBox } from '../pagesbox.js';
import { goalLine } from './goal.js';
import { badge } from '../remind.js';
import { minutesText } from '../../core/streak.js';
import { usualSpeed } from '../listen.js';
import { forecastBlock, passageCard, planActions } from './today.js';

const days = n => `${n} day${n === 1 ? '' : 's'}`;
const upper = s => s[0].toUpperCase() + s.slice(1);

function streakBlock(s, r) {
  const rest = s.rest_days ? `${s.rest_days} rest day${s.rest_days === 1 ? '' : 's'} saved` : s.to_next_rest ? `${days(s.to_next_rest)} to your ${s.rest_name} rest day` : '';
  const title = s.days ? inARow(s.days) : s.longest ? 'Start a new run today' : 'Start your first run today';
  const aim = r.reached ? `You reached ${r.goal} days: choose what’s next` : r.goal ? `${r.left} to go to ${r.goal} days` : s.days >= 2 ? 'Choose a run to aim for' : '';
  const notes = [s.covered ? 'A rest day covered yesterday' : '', s.longest > s.days ? `Longest: ${days(s.longest)}` : '', rest].filter(Boolean);
  return el('section', { class: 'streak', 'aria-label': 'Days in a row' }, [
    el('a', { class: 'star-link', href: '#/run', 'aria-label': `${title}. Choose a run to aim for` }, star(s.done ? 'on' : 'open', s.days)), el('div', {}, [el('h1', {}, title), aim ? el('p', {}, el('a', { href: '#/run' }, aim)) : null, el('p', {}, notes.map(n => `${n}. `).join('').trim())]), weekRow(s.week)]);
}

function progress(t) {
  const n = t.passages.length;
  if (!n) return null;
  return el('div', { class: 'through' }, [
    el('div', { class: 'through-words' }, [el('b', {}, t.done === n ? 'All of today’s passages done' : `${t.done} of ${n} passage${n === 1 ? '' : 's'} done`), t.left_lines ? el('span', {}, `${minutesText(t.left_lines, t.pace.seconds, usualSpeed())} left`) : null]),
    el('div', { class: 'through-bar', 'aria-hidden': 'true' }, n <= 16 ? t.passages.map((_, i) => el('i', { class: i < t.done ? 'on' : '' })) : [el('i', { class: 'on', style: `flex:${t.done}` }), el('i', { style: `flex:${n - t.done}` })])]);
}

function nextBlock(p, today, pace) {
  const from = p.cue.kind === 'surah' ? `from the start of ${p.cue.name}` : `after ${labelOf(p.cue.ayah)}`;
  const facts = [`About ${minutesText(p.lines, pace.seconds, usualSpeed())}`, p.stop.length, p.slips ? `${p.slips} slip${p.slips === 1 ? '' : 's'} to repair` : null, p.kind === 'add' ? 'new material' : null, p.date !== today ? `from ${fmtDate(p.date)}` : null].filter(Boolean);
  return el('section', { class: 'next' }, [
    el('small', {}, `Next, ${from}`), el('h2', {}, `Recite to ${p.stop.text}`), el('p', {}, facts.join(', ')),
    el('a', { class: 'btn primary big', href: `#/review/${p.id}` }, 'Start')]);
}

// The next piece of new material, when there is room for it.
function offerBlock(o) {
  const go = el('button', { class: 'big', onclick: () => reciteNew({ start: o.start.ref, end: o.end.ref }, go) }, 'Recite and add');
  return el('section', { class: 'next offer' }, [el('small', {}, 'New, from your list'), el('h2', {}, o.name), el('p', {}, `${o.ayahs} ayah${o.ayahs === 1 ? '' : 's'}, ${o.length}. There is room for it today.`), go]);
}

// Once a week each: the look back, until it has been read, and the test, until it has been done.
function extras(t) {
  const list = el('ul', { class: 'later links' }), link = (href, title, side) => el('li', {}, el('a', { href }, [el('b', {}, title), el('span', {}, `${side} ›`)]));
  if (t.test) list.append(link('#/test', 'Weekly test', 'five minutes'));
  if (t.last_week) weekSeen(t.last_week.from).then(seen => { if (!seen) list.prepend(link('#/week', 'Your last week', days(t.last_week.days))); }, () => {});
  return list;
}

const row = (p, side) => el('li', {}, el('a', { href: `#/review/${p.id}` }, [el('b', {}, passageName(p)), el('span', {}, side)]));
const tally = t => [`${t.good} Good`, t.hard ? `${t.hard} Hard` : null, t.again ? `${t.again} Again` : null].filter(Boolean).join(', ');

export async function render(root) {
  await joinTouching();
  const reload = () => render(root), t = await api('/api/home'), s = t.streak;
  const open = t.passages.filter(p => p.status === 'open'), done = t.passages.filter(p => p.status !== 'open');
  badge(open.length);
  if (canRecord()) tidy(open.map(p => p.id)).catch(() => {});
  tidyHeard(open.map(p => p.id)).catch(() => {});
  const extra = async () => {
    try {
      const { planned } = await api('/api/plan', { method: 'POST', body: { extra: true } });
      if (planned.length) location.hash = `#/review/${planned[0]}`; else toast('Nothing more worth reviewing today');
    } catch (e) { toast(e.message, 'error'); }
  };
  const back = async () => { await api('/api/break', { method: 'POST', body: { on: false } }); toast('Welcome back'); reload(); };
  fill(root, el('div', { class: 'home' }, [
    streakBlock(s, t.run),
    s.on_break ? el('div', { class: 'notice held' }, [el('p', {}, `On a break since ${fmtDate(s.break_since, { day: 'numeric', month: 'long' })}. Your run is held and reminders are off.`), el('button', { onclick: back }, 'End the break')]) : null,
    goalLine(), pagesBox(), progress(t),
    open.length ? nextBlock(open[0], t.date, t.pace)
      : el('section', { class: 'next' }, !t.in_schedule
        ? [el('h2', {}, 'Your schedule is empty'), el('p', {}, 'Add a page you have revised properly to start.'), el('a', { class: 'btn primary big', href: '#/add' }, 'Add a page')]
        : [el('h2', {}, done.length ? 'That’s everything for today' : 'Nothing is due today'),
          el('p', {}, done.length ? 'Come back tomorrow, or recite one more.' : 'So today can’t break your run. Recite an extra passage if you like.'), el('button', { class: 'big', onclick: extra }, 'Extra passage')]),
    open.length > 1 ? el('ul', { class: 'later' }, open.slice(1).map(p => row(p, minutesText(p.lines, t.pace.seconds, 1, { brackets: false })))) : null,
    t.offer ? offerBlock(t.offer) : null, extras(t),
    done.length ? el('section', {}, [el('h2', {}, 'Done today'), el('ul', { class: 'later finished' }, done.map(p => row(p, tally(p.tally))))]) : null,
    el('details', { class: 'plan' }, [el('summary', {}, 'Plan and forecast'),
      el('p', { class: 'muted' }, `${fmtPages(t.planned_pages)} of your ${t.budget_pages}-page budget planned${t.backlog_pages > 0 ? `. Backlog: ${fmtPages(t.backlog_pages)}` : ''}.`),
      planActions(t, reload),
      open.length ? el('div', { class: 'cards' }, open.map(p => passageCard(p, t.date, reload))) : null,
      ...forecastBlock(t)]),
  ]));
}
