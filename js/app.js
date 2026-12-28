import { el, fill, loadMeta, toast } from './util.js';
import { after, readyOffline, switchTo, watchForUpdates } from './offline.js';
import { startColours } from './pagecolours.js';
import { keepUp, tidyNotices } from './remind.js';
import { carryOnWithPages, countPages, device, fetchPage, onRemoteChange, onStatus, openDevice, syncNow } from './device.js';

const FILES = { today: 'home', settings: 'preferences', progress: 'overview', add: 'choose', page: 'place', surah: 'place', practice: 'spots', repair: 'spots', test: 'checks', week: 'checks', run: 'checks' };
const UNDER = { review: 'today', done: 'today', page: 'progress', surah: 'progress', reports: 'progress', spots: 'progress', practice: 'progress', goal: 'progress', ontime: 'settings', sound: 'settings', repair: 'today', test: 'progress', week: 'today', run: 'today' };  // which button lights up
const NAMED = new Set(['review', 'done', 'page', 'surah', 'repair']);  // screens about one thing: #/page/603
const VIEWS = Object.fromEntries(['today', 'review', 'done', 'add', 'progress', 'page', 'surah', 'spots', 'practice', 'repair', 'test', 'week', 'run', 'goal', 'reports', 'settings', 'ontime', 'sound', 'sync'].map(v => [v, async () => { const m = await import(`./views/${FILES[v] || v}.js`); return m[v] || m; }]));
const root = document.getElementById('view');
let shown = null, shownDay = null, turn = 0, at = null;
const places = new Map();  // how far down each screen was when it was left

async function route() {
  const [path, qs] = (location.hash.slice(2) || 'today').split('?'), [name, arg] = path.split('/');
  const view = !device.api ? 'sync' : VIEWS[name] ? name : 'today';
  // A new screen starts at the top; coming back from one of its pages, a screen is where it was left.
  const here = location.hash, was = shown, scroll = here === at ? scrollY : UNDER[was] === view ? places.get(here) || 0 : 0;
  if (here !== at) places.set(at, scrollY);
  at = here; shown = view;
  showUpdate();
  // Each screen is drawn in a box of its own, so one that is slow to draw can't end up on top of a newer one.
  const mine = ++turn, box = el('div', { hidden: true });
  root.append(box);
  document.querySelectorAll('#nav a').forEach(a => { if (a.dataset.r === (UNDER[view] || view)) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  try {
    const mod = await VIEWS[view]();
    if (device.api) { await loadMeta(); shownDay = device.api.day(); }
    await mod.render(box, NAMED.has(view) ? decodeURIComponent(arg || '') : new URLSearchParams(qs || ''));
  } catch (e) {
    console.error(e);
    fill(box, el('h1', {}, 'That didn’t work'), el('p', { class: 'notice block' }, e.message), el('a', { class: 'btn', href: '#/today' }, 'Back to Today'));
  }
  if (mine !== turn) { box.remove(); return; }
  root.replaceChildren(box);
  box.hidden = false;
  scrollTo(0, scroll);
  root.focus({ preventScroll: true });
}

const pill = document.getElementById('sync-pill');
function showStatus(d) {
  const text = { starting: '', setup: 'Not connected', syncing: 'Syncing…', idle: d.waiting ? 'Waiting to sync' : 'Synced', offline: d.waiting ? 'Offline: saved here' : 'Offline', later: 'Will retry', problem: 'Sync problem' }[d.status];
  pill.hidden = !text; pill.textContent = text;
  pill.className = `pill ${d.status === 'problem' || d.status === 'setup' ? 'problem' : d.waiting || ['offline', 'later', 'syncing'].includes(d.status) ? 'waiting' : ''}`;
}

// A new version has been downloaded: offer it, but not in the middle of a passage.
let update = null;
const updateBar = document.getElementById('update');
updateBar.querySelector('button').addEventListener('click', e => { e.target.disabled = true; switchTo(navigator.serviceWorker, update, () => location.reload()); });
function showUpdate() { updateBar.hidden = !update || ['review', 'done', 'repair', 'test'].includes(shown); }

// Pages missing from this device are fetched one by one as they are needed.
document.addEventListener('error', async e => {
  const t = e.target, src = t.src || t.href?.baseVal || '', m = /pages\/p(\d+)\.webp/.exec(src);
  if (!m || t.dataset.tried) return;
  t.dataset.tried = '1'; t.style.visibility = 'hidden';  // rather than the browser's broken-picture sign
  try { await fetchPage(+m[1]); t.style.visibility = ''; t.setAttribute(t.src ? 'src' : 'href', `pages/p${m[1]}.webp?again`); }
  catch { toast(`Page ${+m[1]} isn’t on this device yet; it needs internet once.`, 'error'); }
}, true);

onStatus(showStatus);
let hadPages = null;
onStatus(({ pages: p }) => { if (hadPages !== null && hadPages < p.total && p.have >= p.total) toast('The whole mushaf is saved. Every page now opens without internet.'); hadPages = p.counted ? p.have : null; });
if ('serviceWorker' in navigator) await Promise.race([after(6000), readyOffline(navigator.serviceWorker, { memory: sessionStorage, reload: () => location.reload() })]).catch(e => console.warn('offline support unavailable', e));
await startColours();
await openDevice();
await countPages().catch(() => {});
if (device.key) await Promise.race([syncNow(), after(1500)]);  // catch up before planning today, unless the connection is slow
onRemoteChange(() => { if (['today', 'progress', 'reports'].includes(shown)) route(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && device.api && shown === 'today' && device.api.day() !== shownDay) route(); });
addEventListener('hashchange', route);
await route();
if (device.api) keepUp().catch(e => console.warn('reminders', e));
tidyNotices().catch(() => {});
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') tidyNotices().catch(() => {}); });
if ('serviceWorker' in navigator) watchForUpdates(navigator.serviceWorker, w => { update = w; showUpdate(); })
  .then(look => document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') look(); })).catch(() => {});
if (device.key) carryOnWithPages();
