// Settings: the run of days first, then every number the scheduler uses.
import { api, el, fill, fmtDate, toast } from '../util.js';
import * as numbers from './settings.js';

const GROUPS = [['Rest days', [
  ['rest_day_every', 'Days revised to earn a rest day', 'A rest day is used by itself when you miss a day.', 'number', 1],
  ['rest_days_max', 'Rest days you can save', '0 turns rest days off.', 'number', 1],
]]];

export async function render(root) {
  const { streak: s } = await api('/api/home'), rest = el('div');
  const change = async on => { await api('/api/break', { method: 'POST', body: { on } }); toast(on ? 'Your run is held' : 'Welcome back'); render(root); };
  fill(root, el('h1', {}, 'Settings'),
    el('fieldset', {}, [el('legend', {}, 'Break'),
      el('p', { class: 'muted' }, s.on_break ? `On a break since ${fmtDate(s.break_since, { day: 'numeric', month: 'long' })}. Your run is held until you end it.`
        : 'For illness or travel. Your run of days is held until you end the break. Ayahs still fall due, so expect more to revise when you come back.'),
      el('button', { onclick: () => change(!s.on_break) }, s.on_break ? 'End the break' : 'Start a break')]),
    rest);
  await numbers.render(rest, null, { heading: el('h2', {}, 'Schedule'), groups: GROUPS });
}
