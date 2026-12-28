// The second listener on this device: downloading it once, and having it listen to a recording. The sound never leaves
// the device; it goes from the recording to a worker and is thrown away.
import { placesToCheck } from '../core/listening.js';
import { load } from './recorder.js';
import { within } from './fetchall.js';
import { BYTES, FILES, VERSION } from './listener-files.js';
import * as store from './store.js';

const STORE = 'hifz-listener', RATE = 16000, FOLDER = new URL(`listen/${VERSION}/`, document.baseURI).href;
export const MEGABYTES = Math.round(BYTES / 1e6);
export const canListen = () => 'caches' in globalThis && 'Worker' in globalThis && 'WebAssembly' in globalThis && ('OfflineAudioContext' in globalThis || 'webkitOfflineAudioContext' in globalThis);

// {have: is it all here, on: is it wanted, busy: downloading, got: bytes so far, problem}
export const listener = { counted: false, have: false, on: false, busy: false, got: 0, problem: '' };
const watchers = new Set();
export const onListener = f => { watchers.add(f); return () => watchers.delete(f); };
const tell = change => { Object.assign(listener, change); for (const f of watchers) f(listener); };

const missing = async () => { const c = await caches.open(STORE), out = []; for (const n of Object.keys(FILES)) if (!await c.match(FOLDER + n)) out.push(n); return out; };
export async function countListener() {
  if (!canListen()) return tell({ counted: true });
  const gone = await missing();
  tell({ counted: true, have: !gone.length, on: !gone.length && await store.get('listener-off') !== true, got: Object.entries(FILES).reduce((n, [k, f]) => n + (gone.includes(k) ? 0 : f.bytes), 0) });
}
const hex = b => Array.from(new Uint8Array(b), x => x.toString(16).padStart(2, '0')).join('');
// One file, a piece at a time so that the bar moves. Kept only if it is exactly the file this version was tested with.
async function fetchOne(name, onBytes) {
  const res = await within(fetch(FOLDER + name, { cache: 'no-store' }), 30000);
  if (!res.ok) throw new Error('The download is not available right now. Try again in a few minutes.');
  const pieces = [], reader = res.body.getReader();
  for (;;) { const { done, value } = await within(reader.read(), 30000); if (done) break; pieces.push(value); onBytes(value.length); }
  const blob = new Blob(pieces);
  if (hex(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())) !== FILES[name].sha256) throw new Error('A file arrived damaged. Try again.');
  const type = name.endsWith('.mjs') ? 'text/javascript' : name.endsWith('.wasm') ? 'application/wasm' : name.endsWith('.json') ? 'application/json' : 'application/octet-stream';
  await (await caches.open(STORE)).put(FOLDER + name, new Response(blob, { headers: { 'Content-Type': type } }));
}
export async function getListener() {
  if (listener.busy) return;
  tell({ busy: true, problem: '' });
  try {
    for (const k of await caches.keys()) if (k === STORE) for (const r of await (await caches.open(k)).keys()) if (!r.url.startsWith(FOLDER)) await (await caches.open(k)).delete(r);  // an older version
    await countListener();
    for (const name of await missing()) { const before = listener.got; try { await fetchOne(name, n => tell({ got: listener.got + n })); } catch (e) { tell({ got: before }); throw e; } }
    await store.forget('listener-off');
    navigator.storage?.persist?.().catch(() => {});
  } catch (e) {
    tell({ problem: e?.name === 'QuotaExceededError' ? `This phone is out of space. It needs about ${MEGABYTES} MB.` : e instanceof TypeError || /too slow/.test(e?.message) ? 'The connection dropped. What has arrived is kept, so you can carry on later.' : e.message });
  }
  await countListener(); tell({ busy: false });
}
export async function turnListener(on) { if (on) await store.forget('listener-off'); else await store.set('listener-off', true); await countListener(); }
export async function removeListener() { await caches.delete(STORE); await countListener(); }

// ------------------------------------------------------------------ listening to one recording
const Offline = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
async function soundOf(blob) {  // one channel at the rate the engine wants
  const bytes = await blob.arrayBuffer(); let heard;
  try { heard = await new Offline(1, 1, RATE).decodeAudioData(bytes); } catch { throw new Error('Hifz couldn’t open this recording to listen to it. You can still play it and check it yourself.'); }
  const out = new Float32Array(heard.length);
  for (let c = 0; c < heard.numberOfChannels; c++) { const d = heard.getChannelData(c); for (let i = 0; i < out.length; i++) out[i] += d[i] / heard.numberOfChannels; }
  return out;
}
// A phone can run out of memory and close the app. A note left behind says so, and it is not tried again by itself.
const NOTE = 'listening-now', HEARD = 'heard';
let job = null;  // one at a time: {pid, done: 0..1, result, watch}

export async function heardBefore(pid, span) {
  const kept = (await store.get(HEARD))?.[pid];
  if (kept?.span === span) return { ...kept, ready: true };
  const note = await store.get(NOTE);
  return note?.pid === pid && job?.pid !== pid ? { crashed: true } : null;
}
// Places someone has listened to and found fine, so they aren't offered again.
export async function keepFine(pid, fine) { const all = await store.get(HEARD) || {}; if (all[pid]) { all[pid].fine = fine; await store.set(HEARD, all); } }
export async function forgetHeard(pid) { const all = await store.get(HEARD) || {}; if (pid in all) { delete all[pid]; await store.set(HEARD, all); } }

export async function tidyHeard(openPids) { const all = await store.get(HEARD) || {}, keep = Object.fromEntries(Object.entries(all).filter(([k]) => openPids.includes(k))); if (Object.keys(keep).length !== Object.keys(all).length) await store.set(HEARD, keep); }

// The passage was submitted before the listener had finished.
export function stopListening(pid) { if (job?.pid === pid) { job.stopped = true; job.stop?.(); } }

// Listen to a passage's recording. onProgress gets 0 to 1. The answer is kept until the passage is submitted.
export function listenTo({ pid, span, from, to, idOf }, onProgress = () => {}) {
  if (job?.pid === pid) { job.watch.add(onProgress); return job.result; }
  if (job) return job.result.catch(() => {}).then(() => listenTo({ pid, span, from, to, idOf }, onProgress));
  const mine = job = { pid, watch: new Set([onProgress]) };
  mine.result = (async () => {
    let worker;
    try {
      const saved = await load(pid, span);
      if (!saved) throw new Error('There is no recording of this passage.');
      const sound = await soundOf(saved.sound), seconds = sound.length / RATE, began = performance.now();
      await store.set(NOTE, { pid, seconds });
      worker = new Worker(new URL('./listener-worker.js', import.meta.url), { type: 'module' });
      const { events, pauses } = await new Promise((ok, no) => {
        mine.stop = () => no(new Error('Stopped.')); if (mine.stopped) mine.stop();
        worker.onerror = e => no(new Error(e.message || 'The second listener could not start.'));
        worker.onmessage = ({ data: m }) => { if (m.type === 'progress') for (const f of mine.watch) f(m.done); else if (m.type === 'heard') ok(m); else if (m.type === 'failed') no(new Error(m.message)); };
        worker.postMessage({ type: 'listen', folder: FOLDER, store: STORE, from, to, sound }, [sound.buffer]);
      });
      const out = { span, seconds: Math.round(seconds), took: Math.round((performance.now() - began) / 100) / 10, ...placesToCheck(events, { from: idOf(`${from.surah}:${from.ayah}`), to: idOf(`${to.surah}:${to.ayah}`), idOf, pauses }) };
      await store.set(HEARD, { ...await store.get(HEARD), [pid]: out });
      return out;
    } finally { worker?.terminate(); await store.forget(NOTE); if (job === mine) job = null; }
  })();
  return mine.result;
}
