// Settings: what people change first, then every number the scheduler uses.
import { api, el, fill, fmtDate, toast } from '../util.js';
import { CHOICES, choice, setColours } from '../pagecolours.js';
import { lastPhoneCheck, linkState, senderKey, status, test, turnOff, turnOn } from '../remind.js';
import { isApple } from '../device.js';
import { MEGABYTES, canListen, countListener, getListener, listener, onListener, removeListener, turnListener } from '../listener.js';
import * as numbers from './settings.js';
import { chooseStart, startsByItself } from '../recorder.js';
import { liveAgain, liveOff } from '../listener.js';

const GROUPS = [['New material', [
  ['new_piece_pages', 'Size of a piece (pages)', 'Up next is offered in pieces of about this size.', 'number', 0.5],
  ['new_pieces_per_day', 'Pieces a day, at most', 'Only offered while your days have room.', 'number', 1],
]], ['Rest days', [
  ['rest_day_every', 'Days revised to earn a rest day', 'A rest day is used by itself when you miss a day.', 'number', 1],
  ['rest_days_max', 'Rest days you can save', '0 turns rest days off.', 'number', 1],
]], ['Weekly test', [
  ['test_every_days', 'Days between tests', 'Today offers one this often.', 'number', 1],
  ['test_questions', 'Places in a test', 'Picked at random from what you know.', 'number', 1],
  ['test_ayahs', 'Ayahs from each place', 'How far to carry on.', 'number', 1],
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
  let linked = false;
  const time = (key, label, help) => {
    const input = el('input', { type: 'time', min: EARLIEST, max: LATEST, value: cfg[key] ?? '' });
    input.addEventListener('change', async () => {
      if (input.value && (input.value < EARLIEST || input.value > LATEST)) { toast('Choose a time between 5 am and 11:45 pm', 'error'); input.value = cfg[key] ?? ''; return; }
      try { cfg = (await api('/api/config', { method: 'PUT', body: { [key]: input.value || null } })).config; toast(linked ? 'Saved. Change it in Shortcuts too.' : input.value ? 'Saved' : 'Turned off'); } catch (e) { problem(e); }
    });
    return el('label', { class: 'field' }, [el('span', {}, label), input, help]);
  };
  const trial = el('button', { onclick: async () => { trial.disabled = true; try { await test(); toast('Sent. It should arrive within a minute or two.'); } catch (e) { problem(e); } trial.disabled = false; } }, 'Send a test');
  // GitHub's own timer is often hours late, so offer to have the iPhone start them.
  const onTime = el('div');
  const draw = at => {
    const s = linkState(at); linked = s.linked;
    if (!s.linked && !isApple) return;
    fill(onTime, el('p', { class: `notice ${s.ok ? 'ok' : ''}` }, s.linked ? s.words : 'These often come late or not at all, because GitHub starts them. Your iPhone can start them on time instead.'),
      el('a', { class: `btn ${s.ok ? '' : 'primary'}`, href: '#/ontime' }, s.ok ? 'See the steps' : s.linked ? 'Check the steps' : 'Set up reminders on time'));
  };
  lastPhoneCheck().then(draw);
  box.append(el('p', { class: 'muted' }, 'On for this device. None come once you have revised.'),
    el('div', { class: 'form-grid' }, [time('reminder_time', 'First reminder', 'If you have not revised yet. Clear it to turn it off.'), time('last_call_time', 'Last call', 'Only if the day is still empty.')]),
    el('div', { class: 'actions' }, [trial, el('button', { onclick: async () => { try { await turnOff(); toast('Reminders are off'); } catch (e) { problem(e); } redraw(); } }, 'Turn off')]), onTime);
  return box;
}

const COMMON = [5, 10, 20];
function pagesADay(cfg, redraw) {
  const save = async v => { try { await api('/api/config', { method: 'PUT', body: { daily_budget_pages: v } }); toast(`${v} pages a day`); } catch (e) { toast(e.message, 'error'); } redraw(); }, now = cfg.daily_budget_pages;
  const other = el('input', { type: 'number', min: 0.5, max: 100, step: 0.5, value: now, 'aria-label': 'Pages a day' });
  other.addEventListener('change', () => save(+other.value));
  return el('fieldset', {}, [el('legend', {}, 'Pages a day'),
    el('div', { class: 'picker-row' }, [el('div', { class: 'seg', role: 'group', 'aria-label': 'Pages a day' }, COMMON.map(n => el('button', { 'aria-pressed': n === now, onclick: () => save(n) }, String(n)))), other]),
    el('p', { class: 'muted small-note' }, `A limit, not a target: quiet days have less. In the long run, ${now} a day leaves room for about ${Math.max(1, Math.round(now * 0.55))} new page${Math.round(now * 0.55) > 1 ? 's' : ''} a week.`)]);
}

function recording(redraw) {
  const now = startsByItself();
  return el('fieldset', {}, [el('legend', {}, 'Recording'),
    el('div', { class: 'seg', role: 'group', 'aria-label': 'When recording starts' }, [[false, 'When I tap Record'], [true, 'Straight away']].map(([on, t]) => el('button', { 'aria-pressed': now === on, onclick: () => { chooseStart(on); redraw(); } }, t))),
    el('p', { class: 'muted small-note' }, now ? 'Tapping Start on Today opens the passage and begins recording.' : 'Choose “Straight away” if you record every passage: it saves a tap each time.'),
    el('p', { class: 'muted' }, 'If your voice cuts out or sounds muffled, compare your phone’s two microphone settings and keep the clearer one.'), el('a', { class: 'btn', href: '#/sound' }, 'Do a sound check')]);
}

function secondListener() {
  const box = el('fieldset');
  if (!canListen()) { box.append(el('legend', {}, 'Second listener'), el('p', { class: 'muted' }, 'This browser can’t run it.')); return box; }
  let past = null, last = 0, off = false; liveOff().then(x => { off = x; if (x) draw(); });
  const draw = () => {
    const l = listener, about = el('p', { class: 'muted' }, 'Follows you on this device while you record, so a peek can show just the ayah you need, and then suggests places to check. It never grades anything, it misses some slips, and it doesn’t judge tajweed.');
    const sum = past?.recordings ? el('p', { class: 'small-note' }, `So far: ${past.recordings} recording${past.recordings === 1 ? '' : 's'}, ${past.places} place${past.places === 1 ? '' : 's'} suggested. ${past.slips} of them ${past.slips === 1 ? 'was a slip' : 'were slips'}, and you found ${past.missed} it had missed.`) : null;
    fill(box, el('legend', {}, 'Second listener'), about, l.problem ? el('p', { class: 'notice block' }, l.problem) : null,
      l.busy ? [el('progress', { max: 100, value: 100 * l.got / (MEGABYTES * 1e6), 'aria-label': 'Downloading' }), el('p', { class: 'muted small-note' }, `${Math.round(l.got / 1e6)} of ${MEGABYTES} MB. Keep Hifz open.`)]
        : !l.have ? [el('button', { onclick: () => getListener() }, l.got > 1e6 ? 'Carry on with the download' : `Set it up (${MEGABYTES} MB)`), el('p', { class: 'muted small-note' }, 'One download, best on Wi-Fi. Recordings never leave this device.')]
          : [el('div', { class: 'seg', role: 'group', 'aria-label': 'Second listener' }, [[true, 'On'], [false, 'Off']].map(([on, t]) => el('button', { 'aria-pressed': l.on === on, onclick: () => turnListener(on) }, t))), sum,
            off && l.on ? el('p', { class: 'notice' }, ['Following along while you recite is off, because Hifz closed twice while doing it. Your recordings are still checked afterwards. ', el('button', { class: 'small', onclick: async () => { await liveAgain(); off = false; draw(); } }, 'Try it again')]) : null,
            el('div', { class: 'actions' }, el('button', { class: 'small', onclick: () => { if (confirm(`Remove the second listener from this device? It frees about ${MEGABYTES} MB, and you can set it up again.`)) removeListener(); } }, 'Remove from this device'))],
      el('p', { class: 'muted small-note' }, ['A computer’s guess, not a teacher. It uses ', el('a', { href: 'https://github.com/yazinsai/tilawa', target: '_blank', rel: 'noopener' }, 'Tilawa'), ' (MIT licence), with the Quran text from ', el('a', { href: 'https://tanzil.net', target: '_blank', rel: 'noopener' }, 'Tanzil'), '.']));
  };
  let seen = false; const stop = onListener(() => { seen ||= box.isConnected; if (seen && !box.isConnected) { stop(); return; } if (listener.busy && Date.now() - last < 200) return; last = Date.now(); draw(); });
  draw(); countListener(); api('/api/heard').then(h => { past = h; draw(); }, () => {});
  return box;
}

const colours = redraw => el('fieldset', {}, [el('legend', {}, 'Mushaf pages'),
  el('div', { class: 'seg', role: 'group', 'aria-label': 'Colour of the mushaf pages' }, Object.entries(CHOICES).map(([k, t]) => el('button', { 'aria-pressed': k === choice, onclick: async () => { await setColours(k); redraw(); } }, t))),
  el('p', { class: 'muted small-note' }, 'Dark pages are easier on the eyes at night. This is for this device only.')]);

export async function render(root) {
  const { streak: s } = await api('/api/home'), cfg = await api('/api/config'), rest = el('div'), advanced = el('details', { class: 'plan', open: render.open }, [el('summary', {}, 'Advanced: every number the scheduler uses'), rest]);
  advanced.addEventListener('toggle', () => { render.open = advanced.open; });
  const change = async on => { await api('/api/break', { method: 'POST', body: { on } }); toast(on ? 'Your run is held' : 'Welcome back'); render(root); };
  fill(root, el('h1', {}, 'Settings'),
    pagesADay(cfg, () => render(root)), reminders(cfg, () => render(root)), recording(() => render(root)), secondListener(), colours(() => render(root)),
    el('fieldset', {}, [el('legend', {}, 'Break'),
      el('p', { class: 'muted' }, s.on_break ? `On a break since ${fmtDate(s.break_since, { day: 'numeric', month: 'long' })}. Your run is held and reminders are off until you end it.`
        : 'For illness or travel. Your run of days is held and reminders stop until you end the break. Ayahs still fall due, so expect more to revise when you come back.'),
      el('button', { onclick: () => change(!s.on_break) }, s.on_break ? 'End the break' : 'Start a break')]),
    el('ul', { class: 'later links' }, el('li', {}, el('a', { href: '#/sync' }, [el('b', {}, 'Sync, pages on this device, and your own copy'), el('span', {}, '›')]))),
    advanced);
  await numbers.render(rest, null, { heading: '', groups: GROUPS });
}
