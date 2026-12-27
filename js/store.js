// What stays on this device: the shared history, a few settings, and the mushaf pages.
import { within } from './fetchall.js';
const open = new Promise((ok, no) => {
  const r = indexedDB.open('hifz', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('events', { keyPath: 'id' }); r.result.createObjectStore('kv'); };
  r.onsuccess = () => { r.result.onversionchange = () => r.result.close(); ok(r.result); };
  r.onerror = () => no(r.error);
});
async function run(store, mode, work) {
  const tx = (await open).transaction(store, mode, { durability: 'strict' }), q = work(tx.objectStore(store));
  return new Promise((ok, no) => { tx.oncomplete = () => ok(q?.result); tx.onerror = tx.onabort = () => no(tx.error || new Error('This device could not save. Is its storage full?')); });
}
export const loadEvents = () => run('events', 'readonly', s => s.getAll());
export const saveEvents = list => run('events', 'readwrite', s => { for (const e of list) s.put(e); });
export const get = key => run('kv', 'readonly', s => s.get(key));
export const set = (key, value) => run('kv', 'readwrite', s => { s.put(value, key); });
export const forget = key => run('kv', 'readwrite', s => { s.delete(key); });

// Page images live in the browser's cache, where the service worker finds them while offline.
const PAGES = 'hifz-pages';
export const pageName = n => `p${String(n).padStart(3, '0')}.webp`;
const pageUrl = n => new URL(`pages/${pageName(n)}`, document.baseURI).href;
export async function savedPages() {
  const keys = await (await caches.open(PAGES)).keys();
  return new Set(keys.map(k => +/p(\d+)\.webp/.exec(k.url)?.[1]));
}
export async function savePage(n, response) {
  const body = await within(response.blob(), 90000);
  if (body.size < 1000) throw new Error(`page ${n} came back empty`);
  await (await caches.open(PAGES)).put(pageUrl(n), new Response(body, { headers: { 'Content-Type': 'image/webp' } }));
}
