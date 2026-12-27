// This device: opens the stored history, answers the screens' requests from it, and syncs when it can.
import { createApi } from '../core/api.js';
import { EventLog } from '../core/log.js';
import { Mushaf } from '../core/mushaf.js';
import { GitHubSync, SyncError } from '../core/sync.js';
import { fetchAll, within } from './fetchall.js';
import * as store from './store.js';

export const REPO = 'hifz-data';
export const isPhone = /iPhone|iPad|iPod|Android/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isApple = isPhone && !/Android/.test(navigator.userAgent);
export const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const BASE = document.querySelector('meta[name="github-api"]').content;
export const OWNER = location.hostname.endsWith('.github.io') ? location.hostname.split('.')[0] : 'local';

export const device = { id: null, log: null, api: null, key: null, status: 'starting', message: '', last: null, waiting: false, pages: { have: 0, total: 610, counted: false, busy: false, paused: false, awake: false, stuck: false, problem: '' } };
const listeners = new Set();
export const onStatus = f => { listeners.add(f); return () => listeners.delete(f); };
const tell = change => { Object.assign(device, change); for (const f of listeners) f(device); };
let onRemote = () => {};
export const onRemoteChange = f => { onRemote = f; };

let saving = Promise.resolve();
const tabs = 'BroadcastChannel' in window ? new BroadcastChannel('hifz') : null;

export async function openDevice() {
  device.id = await store.get('device');
  if (!device.id) await store.set('device', device.id = `${isPhone ? 'phone' : 'computer'}-${Array.from(crypto.getRandomValues(new Uint8Array(5)), b => (b % 36).toString(36)).join('')}`);
  device.key = await store.get('key');
  device.last = await store.get('last-sync');
  device.log = new EventLog(device.id, { onChange: list => {
    saving = Promise.all([saving.catch(() => {}), store.saveEvents(list)]);
    tabs?.postMessage(list);
    tell({ waiting: true });
    syncSoon();
  } });
  device.log.merge(await store.loadEvents());
  const m = await store.get('mushaf');
  if (m) device.api = createApi(new Mushaf(m), device.log);
  if (tabs) tabs.onmessage = e => { if (device.log.merge(e.data).length) onRemote(); };
  tell({ status: device.key ? 'idle' : 'setup', waiting: !!(await sync(true)).unsent(device.id, device.log.own()).length });
  addEventListener('online', () => syncNow());
  addEventListener('offline', () => tell({ status: 'offline' }));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' || device.waiting) syncNow(); });
  setInterval(() => { if (document.visibilityState === 'visible') syncNow(); }, 60000);
}

// Answer a screen's request, and only report success once it is safely stored on this device.
export async function answer(path, options) {
  const out = device.api.handle(path, options);
  await saving;
  return JSON.parse(JSON.stringify(out));
}

const sync = async () => new GitHubSync({ owner: OWNER, repo: REPO, key: device.key, base: BASE, memory: (await store.get('sync')) || {} });

export const syncFile = async path => (await sync()).file(path);
export const tellGitHub = async (type, payload) => (await sync()).dispatch(type, payload);

// Try a new key; keep it only if it opens the private repository.
export async function connect(key) {
  const s = new GitHubSync({ owner: OWNER, repo: REPO, key, base: BASE });
  await s.check();
  if (!device.api) {
    const m = await (await s.file('mushaf.json')).json();
    await store.set('mushaf', m);
    device.api = createApi(new Mushaf(m), device.log);
  }
  await store.set('key', device.key = key);
  await store.set('sync', s.memory);
  navigator.storage?.persist?.().catch(() => {});
  tell({ status: 'idle', message: '' });
  await syncNow();
}
export async function disconnect() { await store.forget('key'); tell({ key: null, status: 'setup', message: '' }); }

let timer = 0, running = null, again = false;
const syncSoon = () => { clearTimeout(timer); timer = setTimeout(syncNow, 1500); };
export function syncNow() {
  if (!device.key || !device.api) return Promise.resolve();
  if (running) { again = true; return running; }
  const once = () => (navigator.locks ? navigator.locks.request('hifz-sync', exchange) : exchange());  // one tab at a time
  return running = once().finally(() => { running = null; if (again) { again = false; syncSoon(); } });
}
async function exchange() {
  if (!navigator.onLine) { tell({ status: 'offline' }); return; }
  tell({ status: 'syncing' });
  try {
    const s = await sync(), take = async events => {
      const fresh = device.log.merge(events);
      if (fresh.length) { await store.saveEvents(fresh); tabs?.postMessage(fresh); if (fresh.some(e => e.dev !== device.id)) onRemote(); }
    };
    const { events, done } = await s.pull();
    await take(events); done();
    await store.set('sync', s.memory);
    await s.push(device.id, () => device.log.own(), take);
    await store.set('sync', s.memory);
    await store.set('last-sync', device.last = Date.now());
    tell({ status: 'idle', message: '', waiting: s.unsent(device.id, device.log.own()).length > 0 });
    carryOnWithPages();
  } catch (e) {
    const kind = e instanceof SyncError ? e.kind : 'other';
    tell({ status: kind === 'offline' ? 'offline' : kind === 'key' || kind === 'missing' ? 'problem' : 'later', message: e.message });
  }
}

// ------------------------------------------------------------------ mushaf pages
const setPages = change => tell({ pages: { ...device.pages, ...change } });
export async function countPages() { setPages({ counted: true, have: (await store.savedPages()).size, paused: !!(await store.get('pages-paused')) }); }
const pageNumbers = () => [...device.api.state().snap.pages].filter((p, i, a) => p !== a[i - 1]);
const FULL = e => e?.name === 'QuotaExceededError' || /quota|storage full/i.test(e?.message || '');
const savePageFrom = async (s, n) => store.savePage(n, await within(s.file(`pages/${store.pageName(n)}`), 60000));

let screen = null;  // keeps the phone awake while someone is waiting for the download
const stayAwake = async () => { try { if (device.pages.awake && device.pages.busy && document.visibilityState === 'visible') screen = await navigator.wakeLock?.request('screen'); } catch { /* not allowed: the phone may sleep, and the download carries on afterwards */ } };

// Every page, once. It carries on by itself after a gap in the connection, a locked phone or a closed app.
export async function downloadPages({ asked = false } = {}) {
  if (!device.key || !device.api) return;
  if (asked) { await store.forget('pages-paused'); setPages({ paused: false, awake: true, problem: '' }); stayAwake(); }
  if (device.pages.busy || device.pages.paused) return;
  setPages({ busy: true, problem: '' }); stayAwake();
  let problem = null;
  try {
    const have = await store.savedPages(), s = await sync();
    problem = await fetchAll(pageNumbers().filter(p => !have.has(p)), async n => { await savePageFrom(s, n); have.add(n); setPages({ have: have.size }); },
      { stopped: () => device.pages.paused, hopeless: e => FULL(e) || ['key', 'missing'].includes(e.kind) });
  } catch (e) { problem = e; }
  const lasting = problem && (FULL(problem) || ['key', 'missing'].includes(problem.kind));
  setPages({ busy: false, awake: false, stuck: !!lasting, problem: !problem ? '' : FULL(problem) ? 'This phone is out of space. Free up about 150 MB, then try again.' : lasting ? problem.message : 'The connection dropped. It carries on by itself when there is internet.' });
  screen?.release?.().catch(() => {}); screen = null;
}
export async function pausePages() { await store.set('pages-paused', true); setPages({ paused: true }); }
// Called after every successful sync, so about once a minute while the app is open, and when it comes back into view.
const allowed = () => !(isApple && !installed);  // in Safari itself, iPhones may throw the pages away again
export function carryOnWithPages() { const p = device.pages; if (allowed() && p.counted !== false && p.have < p.total && !p.busy && !p.paused && !p.stuck) downloadPages(); }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { stayAwake(); if (device.status !== 'starting') carryOnWithPages(); } });
// A page that isn't on the device yet: fetch just that one, then show it.
const fetching = new Map();
export function fetchPage(n) {
  if (!fetching.has(n)) fetching.set(n, (async () => { const s = await sync(); await savePageFrom(s, n); await countPages(); })().finally(() => setTimeout(() => fetching.delete(n), 5000)));
  return fetching.get(n);
}
