// The second listener on this device: downloading it once, and having it listen to a recording. The sound never leaves
// the device; it goes from the recording to a worker and is thrown away.
import { leaps } from '../core/leaps.js';
import { placesToCheck, progress } from '../core/listening.js';
import { alike } from '../core/similar.js';
import { similarTable } from './ayahsheet.js';
import { device } from './device.js';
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
// Marks made before the answer came were filled in with the verse that was heard: once is enough.
export async function keepTold(pid) { const all = await store.get(HEARD) || {}; if (all[pid]) { all[pid].told = true; await store.set(HEARD, all); } }
export async function forgetHeard(pid) { const all = await store.get(HEARD) || {}; if (pid in all) { delete all[pid]; await store.set(HEARD, all); } }

export async function tidyHeard(openPids) { const all = await store.get(HEARD) || {}, keep = Object.fromEntries(Object.entries(all).filter(([k]) => openPids.includes(k))); if (Object.keys(keep).length !== Object.keys(all).length) await store.set(HEARD, keep); }

// The passage was submitted before the listener had finished.
export function stopListening(pid) { if (job?.pid === pid) { job.stopped = true; job.stop?.(); } }

// A worker with the engine in it. on: {at, progress}. ask() sends something; heard is the promise of the final answer.
function openEngine({ from, to }, on = {}) {
  const worker = new Worker(new URL('./listener-worker.js', import.meta.url), { type: 'module' }); let no, ready;
  const isReady = new Promise(ok => { ready = ok; }), heard = new Promise((ok, bad) => {
    no = bad;
    worker.onerror = e => bad(new Error(e.message || 'The second listener could not start.'));
    worker.onmessage = ({ data: m }) => { if (m.type === 'heard') ok(m); else if (m.type === 'failed') bad(new Error(m.message)); else if (m.type === 'ready') ready(); else on[m.type]?.(m); };
  });
  heard.catch(() => {});
  worker.postMessage({ type: 'open', folder: FOLDER, store: STORE, from, to });
  return { heard, isReady, ask: (m, move) => worker.postMessage(m, move || []), stop: why => { worker.terminate(); no(new Error(why || 'Stopped.')); } };
}
// What is needed to tell a leap to another verse from a slip. Without the table of similar verses, fewer are recognised.
async function verses() { const m = device.api.mushaf; await similarTable().catch(() => {}); return { lines: id => m.lengths[id - 1], surah: id => m.surah[id - 1], alike: alike(m.similar || []) }; }
const answer = async ({ span, from, to, end = to, idOf }, { events, pauses, seconds }, took) => ({ span, seconds: Math.round(seconds), took: Math.round(took * 10) / 10, ...placesToCheck(events, { from: idOf(`${from.surah}:${from.ayah}`), to: idOf(`${to.surah}:${to.ayah}`), end: idOf(`${end.surah}:${end.ayah}`), idOf, pauses, ...await verses() }) });
const keepAnswer = async (pid, out) => { await store.set(HEARD, { ...await store.get(HEARD), [pid]: out }); return out; };

// Listen to a passage's recording. onProgress gets 0 to 1. The answer is kept until the passage is submitted.
export function listenTo(what, onProgress = () => {}) {
  const { pid, span } = what;
  if (job?.pid === pid) { job.watch.add(onProgress); return job.result; }
  if (job) return job.result.catch(() => {}).then(() => listenTo(what, onProgress));
  const mine = job = { pid, watch: new Set([onProgress]) };
  mine.result = (async () => {
    let engine;
    try {
      const saved = await load(pid, span);
      if (!saved) throw new Error('There is no recording of this passage.');
      const sound = await soundOf(saved.sound), seconds = sound.length / RATE, began = performance.now();
      if (mine.stopped) throw new Error('Stopped.');
      await store.set(NOTE, { pid, seconds });
      engine = openEngine(what, { progress: m => { for (const f of mine.watch) f(m.done / seconds); } }); mine.stop = () => engine.stop();
      engine.ask({ type: 'sound', sound, rate: RATE }, [sound.buffer]); engine.ask({ type: 'end' });
      return await keepAnswer(pid, await answer(what, await engine.heard, (performance.now() - began) / 1000));
    } finally { engine?.stop(); await store.forget(NOTE); if (job === mine) job = null; }
  })();
  return mine.result;
}

// ------------------------------------------------------------------ listening along while someone recites
// It follows where they are, so that a peek can offer just the ayah they need, and its answer is ready once they stop.
// A phone short of memory may close the app over it: after that has happened twice, it stays off until it is chosen again.
const TROUBLE = 'live-trouble', MOST_TROUBLE = 2;
export const liveOff = async () => (await store.get(TROUBLE) || 0) >= MOST_TROUBLE;
export const liveAgain = () => store.forget(TROUBLE);
export async function follow(what) {
  if (!canListen()) return null;
  if (!listener.counted) await countListener();
  if (!listener.on) return null;
  const note = await store.get(NOTE); if (note?.live) { await store.set(TROUBLE, (await store.get(TROUBLE) || 0) + 1); await store.forget(NOTE); }
  if (await liveOff()) return null;
  const m = device.api.mushaf; what = { ...what, idOf: r => m.resolve(r) };
  const { pid, idOf } = what, last = idOf(`${what.end.surah}:${what.end.ayah}`); const first = idOf(`${what.from.surah}:${what.from.ayah}`), most = idOf(`${what.to.surah}:${what.to.ayah}`); let engine = null, place = null, words = [], known = null, walk = progress(last), sent = 0, live = false, tell = () => {};
  const warm = () => engine ??= openEngine(what, { at: m => { const id = idOf(`${m.surah}:${m.ayah}`); if (id) { place = { id, word: m.word, of: m.of, t: m.t }; words.push({ ...place, fit: m.fit, since: m.since ? { id: idOf(`${m.since.surah}:${m.since.ayah}`) } : null }); walk.step(id, m.word, m.of); tell({ ...place, left: id >= first && id <= last ? last - id : null, done: walk.done, past: walk.past }); } } });
  verses().then(v => { known = v; });
  // Still somewhere else since they left their place? Then that is where they need help, not where they are now.
  const gone = () => { const l = known && leaps(words, { from: first, to: walk.past ?? last, ...known }).at(-1); return l && !l.back ? { id: l.id, to: l.to } : null; };
  warm();  // it takes a few seconds to load: begin while the cue is being read
  return {
    onPlace(f) { tell = f; },
    name: id => m.ref(id),
    // What to say once the end has been reached: a title, and what happens to anything recited after it.
    arrived({ past }) {
      const more = past ? past - last : 0;
      if (more) return ['Past the end of your passage', `${more} more ayah${more === 1 ? '' : 's'} so far, to ${m.ref(past)}. ${more === 1 ? 'It' : 'They'} can be graded too.`];
      return ['That’s the end of your passage', what.kind === 'add' ? 'Stop here. Only the ayahs you chose are added.' : idOf(`${what.to.surah}:${what.to.ayah}`) === last ? 'Stop here. What comes next isn’t in your schedule.' : 'Stop here, or carry on if you have time: what you recite after this can be graded too.'];
    },
    forget: () => forgetHeard(pid),
    leave() { if (!live) this.cancel(); },  // the screen was left without recording
    // The sound from the first moment of the recording on, in whatever rate the microphone gives.
    begin() { if (live) { engine?.stop(); engine = null; } warm(); live = true; place = null; words = []; walk = progress(last); sent = 0; store.set(NOTE, { pid, live: true }); forgetHeard(pid); },
    hear(sound, rate) { if (live && engine) { sent += sound.length / rate; engine.ask({ type: 'sound', sound, rate }, [sound.buffer]); } },
    past: () => walk.past,  // the last ayah recited in full after the end of the passage
    where: () => place && { ...place, ago: sent - place.t, jump: gone(), inside: place.id >= first && place.id <= most },
    // The recording has ended: finish what is left, and keep the answer as if the recording had been listened to.
    end() {
      if (!live || !engine) return;
      const mine = { pid, watch: new Set() }, e = engine, before = job?.result, began = performance.now(); engine = null; live = false;
      mine.stop = () => e.stop(); e.ask({ type: 'end' });
      mine.result = (async () => { try { await before?.catch(() => {}); return await keepAnswer(pid, { ...await answer(what, await e.heard, (performance.now() - began) / 1000), live: true }); } finally { e.stop(); await store.forget(NOTE); await store.forget(TROUBLE); if (job === mine) job = null; } })();
      mine.result.catch(() => {}); job = mine;
    },
    cancel() { engine?.stop(); engine = null; live = false; place = null; store.forget(NOTE); },
  };
}
