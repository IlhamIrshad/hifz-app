import { el, fill, loadMeta, toast } from './util.js';
import { countPages, device, downloadPages, fetchPage, installed, isApple, onRemoteChange, onStatus, openDevice, syncNow } from './device.js';

const VIEWS = Object.fromEntries(['today', 'review', 'add', 'progress', 'reports', 'settings', 'sync'].map(v => [v, () => import(`./views/${v}.js`)]));
const root = document.getElementById('view');
let shown = null, shownDay = null;

async function route() {
  const [path, qs] = (location.hash.slice(2) || 'today').split('?'), [name, arg] = path.split('/');
  const view = !device.api ? 'sync' : VIEWS[name] ? name : 'today';
  shown = view;
  document.querySelectorAll('#nav a').forEach(a => { if (a.dataset.r === (view === 'review' ? 'today' : view)) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  try {
    const mod = await VIEWS[view]();
    if (device.api) { await loadMeta(); shownDay = device.api.day(); }
    await mod.render(root, view === 'review' ? decodeURIComponent(arg || '') : new URLSearchParams(qs || ''));
  } catch (e) {
    console.error(e);
    fill(root, el('h1', {}, 'That didn’t work'), el('p', { class: 'notice block' }, e.message), el('a', { class: 'btn', href: '#/today' }, 'Back to Today'));
  }
  root.focus({ preventScroll: true });
}

const pill = document.getElementById('sync-pill');
function showStatus(d) {
  const text = { starting: '', setup: 'Not connected', syncing: 'Syncing…', idle: d.waiting ? 'Waiting to sync' : 'Synced', offline: d.waiting ? 'Offline: saved here' : 'Offline', later: 'Will retry', problem: 'Sync problem' }[d.status];
  pill.hidden = !text; pill.textContent = text;
  pill.className = `pill ${d.status === 'problem' || d.status === 'setup' ? 'problem' : d.waiting || ['offline', 'later', 'syncing'].includes(d.status) ? 'waiting' : ''}`;
}

// Pages missing from this device are fetched one by one as they are needed.
document.addEventListener('error', async e => {
  const t = e.target, src = t.src || t.href?.baseVal || '', m = /pages\/p(\d+)\.webp/.exec(src);
  if (!m || t.dataset.tried) return;
  t.dataset.tried = '1';
  try { await fetchPage(+m[1]); t.setAttribute(t.src ? 'src' : 'href', `pages/p${m[1]}.webp?again`); }
  catch { toast(`Page ${+m[1]} isn’t on this device yet; it needs internet once.`, 'error'); }
}, true);

async function startServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const reg = await navigator.serviceWorker.register('sw.js');
  if (reg.waiting && navigator.serviceWorker.controller) {  // an update downloaded last time: switch to it now, before anything is open
    const switched = new Promise(ok => navigator.serviceWorker.addEventListener('controllerchange', ok, { once: true }));
    reg.waiting.postMessage('use-new-version');
    await Promise.race([switched, new Promise(ok => setTimeout(ok, 3000))]);
    if (!sessionStorage.updated) { sessionStorage.updated = '1'; location.reload(); await new Promise(() => {}); }
  }
  delete sessionStorage.updated;
  if (!navigator.serviceWorker.controller) await Promise.race([new Promise(ok => navigator.serviceWorker.addEventListener('controllerchange', ok, { once: true })), new Promise(ok => setTimeout(ok, 4000))]);
}

onStatus(showStatus);
await startServiceWorker().catch(e => console.warn('offline support unavailable', e));
await openDevice();
await countPages().catch(() => {});
if (device.key) await Promise.race([syncNow(), new Promise(ok => setTimeout(ok, 5000))]);  // catch up before planning today
onRemoteChange(() => { if (['today', 'progress', 'reports'].includes(shown)) route(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && device.api && shown === 'today' && device.api.day() !== shownDay) route(); });
addEventListener('hashchange', route);
await route();
if (device.key && device.pages.have < device.pages.total && !(isApple && !installed)) downloadPages();
