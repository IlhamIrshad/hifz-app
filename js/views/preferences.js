// Settings: the run of days first, then every number the scheduler uses.
import { api, el, fill, fmtDate, toast } from '../util.js';
import { senderKey, status, test, turnOff, turnOn } from '../remind.js';
import * as numbers from './settings.js';

const GROUPS = [['Rest days', [
  ['rest_day_every', 'Days revised to earn a rest day', 'A rest day is used by itself when you miss a day.', 'number', 1],
  ['rest_days_max', 'Rest days you can save', '0 turns rest days off.', 'number', 1],
]]];

const EARLIEST = '05:00', LATEST = '23:45';  // the sender is awake between these
const WHY_NOT = {
  install: 'Reminders only work from the Hifz app on your Home Screen, not in Safari.',
  unsupported: 'This browser can’t show reminders. On an iPhone they need iOS 16.4 or later.',
  refused: 'Notifications for Hifz are switched off on this device. On an iPhone, turn them on under Settings > Notifications > Hifz, then come back here.',
};

function reminders(cfg, redraw) {
  const now = status(), box = el('fieldset', {}, el('legend', {}, 'Reminders')), problem = e => toast(e.message, 'error');
  if (WHY_NOT[now]) { box.append(el('p', { class: 'muted' }, WHY_NOT[now])); return box; }
  if (now === 'off') {
    let key = null;
    const go = el('button', { class: 'primary', onclick: async () => {
      go.disabled = true;
      try { if (!key) key = await senderKey(); toast(await turnOn(key) ? 'Reminders are on' : 'Notifications were not allowed', ''); redraw(); }
      catch (e) { problem(e); go.disabled = false; }
    } }, 'Turn on reminders');
    senderKey().then(k => { key = k; }, () => {});
    box.append(el('p', { class: 'muted' }, 'At most two a day on this device, and none once you have revised. Your phone will ask you to allow notifications.'), go);
    return box;
  }
  const time = (key, label, help) => {
    const input = el('input', { type: 'time', min: EARLIEST, max: LATEST, value: cfg[key] ?? '' });
    input.addEventListener('change', async () => {
      if (input.value && (input.value < EARLIEST || input.value > LATEST)) { toast('Choose a time between 5 am and 11:45 pm', 'error'); input.value = cfg[key] ?? ''; return; }
      try { cfg = (await api('/api/config', { method: 'PUT', body: { [key]: input.value || null } })).config; toast(input.value ? 'Saved' : 'Turned off'); } catch (e) { problem(e); }
    });
    return el('label', { class: 'field' }, [el('span', {}, label), input, help]);
  };
  const trial = el('button', { onclick: async () => { trial.disabled = true; try { await test(); toast('Sent. It should arrive within a minute or two.'); } catch (e) { problem(e); } trial.disabled = false; } }, 'Send a test');
  box.append(el('p', { class: 'muted' }, 'On for this device. They can arrive some minutes late, and none come once you have revised.'),
    el('div', { class: 'form-grid' }, [time('reminder_time', 'First reminder', 'If you have not revised yet. Clear it to turn it off.'), time('last_call_time', 'Last call', 'Only if the day is still empty.')]),
    el('div', { class: 'actions' }, [trial, el('button', { onclick: async () => { try { await turnOff(); toast('Reminders are off'); } catch (e) { problem(e); } redraw(); } }, 'Turn off')]));
  return box;
}

export async function render(root) {
  const { streak: s } = await api('/api/home'), cfg = await api('/api/config'), rest = el('div');
  const change = async on => { await api('/api/break', { method: 'POST', body: { on } }); toast(on ? 'Your run is held' : 'Welcome back'); render(root); };
  fill(root, el('h1', {}, 'Settings'),
    reminders(cfg, () => render(root)),
    el('fieldset', {}, [el('legend', {}, 'Break'),
      el('p', { class: 'muted' }, s.on_break ? `On a break since ${fmtDate(s.break_since, { day: 'numeric', month: 'long' })}. Your run is held and reminders are off until you end it.`
        : 'For illness or travel. Your run of days is held and reminders stop until you end the break. Ayahs still fall due, so expect more to revise when you come back.'),
      el('button', { onclick: () => change(!s.on_break) }, s.on_break ? 'End the break' : 'Start a break')]),
    rest);
  await numbers.render(rest, null, { heading: el('h2', {}, 'Schedule'), groups: GROUPS });
}
