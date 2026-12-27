// This device: opens the stored history, answers the screens' requests from it, and syncs when it can.
import { createApi } from '../core/api.js';
import { EventLog } from '../core/log.js';
import { Mushaf } from '../core/mushaf.js';
import { GitHubSync, SyncError } from '../core/sync.js';
import * as store from './store.js';

export const REPO = 'hifz-data';
export const isPhone = /iPhone|iPad|iPod|Android/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isApple = isPhone && !/Android/.test(navigator.userAgent);
export const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const BASE = document.querySelector('meta[name="github-api"]').content;
export const OWNER = location.hostname.endsWith('.github.io') ? location.hostname.split('.')[0] : 'local';

export const device = { id: null, log: null, api: null, key: null, status: 'starting', message: '', last: null, waiting: false, pages: { have: 0, total: 610, busy: false, problem: '' } };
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
  } catch (e) {
    const kind = e instanceof SyncError ? e.kind : 'other';
    tell({ status: kind === 'offline' ? 'offline' : kind === 'key' || kind === 'missing' ? 'problem' : 'later', message: e.message });
  }
}

// ------------------------------------------------------------------ mushaf pages
export async function countPages() { tell({ pages: { ...device.pages, have: (await store.savedPages()).size } }); }
const pageNumbers = () => [...device.api.state().snap.pages].filter((p, i, a) => p !== a[i - 1]);
export async function downloadPages() {
  if (device.pages.busy || !device.key || !device.api) return;
  tell({ pages: { ...device.pages, busy: true, problem: '' } });
  try {
    const have = await store.savedPages(), todo = pageNumbers().filter(p => !have.has(p)), s = await sync();
    let problem = null;
    const worker = async () => {
      while (todo.length && !problem) {
        const n = todo.shift();
        try { await store.savePage(n, await s.file(`pages/${store.pageName(n)}`)); have.add(n); tell({ pages: { ...device.pages, have: have.size } }); }
        catch (e) { problem = e; }
      }
    };
    await Promise.all(Array.from({ length: 5 }, worker));
    if (problem) throw problem;
    tell({ pages: { ...device.pages, busy: false } });
  } catch (e) { tell({ pages: { ...device.pages, busy: false, problem: e.message } }); }
}
// A page that isn't on the device yet: fetch just that one, then show it.
const fetching = new Map();
export function fetchPage(n) {
  if (!fetching.has(n)) fetching.set(n, (async () => { const s = await sync(); await store.savePage(n, await s.file(`pages/${store.pageName(n)}`)); await countPages(); })().finally(() => setTimeout(() => fetching.delete(n), 5000)));
  return fetching.get(n);
}
