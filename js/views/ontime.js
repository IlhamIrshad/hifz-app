// How to have the iPhone's own Shortcuts app start the reminders, since GitHub's timer often comes hours late.
import { clockWords, reminderTimes } from '../../core/reminders.js';
import { OWNER, REPO, device, isApple, onStatus, syncNow } from '../device.js';
import { lastPhoneCheck, linkState } from '../remind.js';
import { api, el, fill, toast } from '../util.js';

const ADDRESS = `https://api.github.com/repos/${OWNER}/${REPO}/dispatches`, NAME = 'Hifz reminder';
const LOOK_AGAIN = 15000;  // ms: while someone is trying it out

async function copy(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* older browsers */ }
  const box = el('textarea', { readonly: true, style: 'position:fixed;top:0;opacity:0' }); box.value = text;
  document.body.append(box); box.select();
  const done = document.execCommand('copy'); box.remove();
  return done;
}
// What it is, where it goes, and a button. The key itself is never shown.
function piece(where, shown, text) {
  const b = el('button', { 'aria-label': `Copy ${shown}`, onclick: async () => {
    if (!await copy(text())) { toast('This browser would not copy it', 'error'); return; }
    for (const x of document.querySelectorAll('.piece button')) x.textContent = 'Copy';
    b.textContent = 'Copied'; b.closest('.piece').classList.add('done');
  } }, 'Copy');
  return el('div', { class: 'piece' }, [el('span', { class: 'who' }, [el('small', {}, where), el('b', {}, shown)]), b]);
}
const b = t => el('b', {}, t);
const step = (...parts) => el('li', {}, parts);

const making = () => el('ol', { class: 'steps' }, [
  step('Open the ', b('Shortcuts'), ' app and tap ', b('+'), ' to make a new shortcut. Name it “', NAME, '”.'),
  step('Search the actions for ', b('Get Contents of URL'), ' and add it. Then paste this where it says URL:', piece('URL', 'The address', () => ADDRESS)),
  step('Tap the arrow on that action (or ', b('Show More'), ') and change Method to ', b('POST'), '.'),
  step('Open ', b('Headers'), ' and add one:', piece('Key', 'Authorization', () => 'Authorization'), piece('Text', 'Your Hifz key', () => `Bearer ${device.key}`)),
  step('Leave Request Body on ', b('JSON'), '. Tap ', b('Add new field'), ', choose ', b('Text'), ', and fill it in:', piece('Key', 'event_type', () => 'event_type'), piece('Text', 'iphone-check', () => 'iphone-check')),
  step('Tap the play button. If your iPhone asks to connect to api.github.com, allow it. Within a minute or so you should get a notification.'),
]);
const running = { 27: ([first, second]) => el('ol', { class: 'steps' }, [
  step('In the shortcut, tap ', b('Edit'), ', then ', b('Automation'), ', then ', b('Time of Day'), '. Set ', b(first), ', every day.'),
  step('Tap the arrow beside the time and turn ', b('Confirm Before Run'), ' off.'),
  step('Tap ⓘ, then ', b('Privacy'), ', and check that ', b('Allow Running When Locked'), ' is on.'),
  second && step('Go back to your shortcuts. Touch and hold this one, tap ', b('Duplicate'), ', and set the copy to ', b(second), '. Check that its automation is on, and the two settings above too.'),
].filter(Boolean)), 26: ([first, second]) => el('ol', { class: 'steps' }, [
  step('In Shortcuts, tap ', b('Automation'), ' at the bottom, then ', b('+'), ', then ', b('Time of Day'), '.'),
  step('Set ', b(first), ' and ', b('Daily'), ', choose ', b('Run Immediately'), ', then tap ', b('Next'), '.'),
  step('Pick your “', NAME, '” shortcut.'),
  second && step('Do the same again for ', b(second), '.'),
].filter(Boolean)) };

const HELP = [
  ['Bad credentials', 'The key did not come across whole. Copy “Your Hifz key” again and replace what is in the Text box beside Authorization.'],
  ['Requires authentication', 'The header’s name is wrong. Copy “Authorization” again, with nothing before or after it.'],
  ['Not Found', 'Either Method is not POST, or the address is incomplete.'],
  ['“event_type” wasn’t supplied', 'Copy the two pieces for the request body again.'],
];

export async function render(root) {
  const cfg = await api('/api/config'), times = reminderTimes(cfg).map(clockWords), page = el('div', { class: 'ontime' }), seen = el('div', { 'aria-live': 'polite' }), how = el('div');
  const choose = v => { render.version = v; fill(how, el('div', { class: 'seg', role: 'group', 'aria-label': 'Your iPhone’s version' }, [[27, 'iOS 27'], [26, 'iOS 26 or older']].map(([n, t]) => el('button', { 'aria-pressed': n === v, onclick: () => choose(n) }, t))), running[v](times)); };
  const crumbs = el('div', { class: 'crumbs' }, el('a', { href: '#/settings' }, '‹ Settings'));
  if (!times.length) { fill(root, crumbs, el('h1', {}, 'Reminders on time'), el('p', { class: 'lede' }, 'Both reminder times are cleared. Set one in Settings first.')); return; }
  choose(render.version || 27);
  fill(page, crumbs, el('h1', {}, 'Reminders on time'),
    el('p', { class: 'lede' }, `GitHub often starts reminders late or skips them. With a shortcut, your iPhone starts them itself at ${times.join(' and ')}. Setting it up takes about 5 minutes, once.`),
    !isApple && el('p', { class: 'notice' }, 'Open this page in Hifz on your iPhone, so you can copy and paste there.'),
    seen,
    el('h2', {}, '1. Make the shortcut'), el('p', { class: 'muted' }, 'Copy each piece here, then switch to Shortcuts and paste it.'), making(),
    el('details', { class: 'plan' }, [el('summary', {}, 'No notification? What Shortcuts says, and what to do'), el('dl', { class: 'help' }, HELP.flatMap(([says, fix]) => [el('dt', {}, says), el('dd', {}, fix)])), el('p', { class: 'muted small-note' }, 'If Shortcuts shows nothing at all, the check was accepted. Give it a minute.')]),
    el('h2', {}, '2. Have it run by itself'), el('p', { class: 'muted' }, 'Your version is under Settings > General > About on the iPhone.'), how,
    el('h2', {}, 'Good to know'),
    el('ul', { class: 'tips' }, [
      el('li', {}, 'The shortcut holds your Hifz key, so don’t share the shortcut with anyone.'),
      el('li', {}, 'When you replace the key, which is about once a year, paste the new one into Shortcuts too.'),
      el('li', {}, 'If you change your reminder times in Hifz, change them in Shortcuts as well.'),
      el('li', {}, 'Your iPhone needs to be on, with internet, at those times. After a restart, unlock it once.'),
    ]));
  fill(root, page);
  const draw = async () => { const at = await lastPhoneCheck(), state = linkState(at); if (page.isConnected) fill(seen, el('p', { class: `notice ${state.ok ? 'ok' : ''}` }, state.words)); };
  const stop = onStatus(d => { if (d.status === 'idle') draw(); });
  const timer = setInterval(() => { if (!page.isConnected) { stop(); clearInterval(timer); } else if (document.visibilityState === 'visible') syncNow(); }, LOOK_AGAIN);
  await draw();
}
