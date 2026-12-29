// Listens to one recitation, live or from a recording, away from the screen's own thread, with the Tilawa engine (MIT licence, see NOTICE.md next
// to its files). Everything runs on this device: the only files it opens are the engine's own, already downloaded.
import { loudness, quietSpells } from '../core/listening.js';
const PIECE = 0.5, SAY_EVERY = 4;  // seconds of sound at a time

async function start(folder, store) {
  const kept = await caches.open(store), file = async name => { const r = await kept.match(folder + name) || await fetch(folder + name); if (!r?.ok) throw new Error('The second listener isn’t complete on this device. Set it up again in Settings.'); return r; };
  const module = async name => { const u = URL.createObjectURL(new Blob([await (await file(name)).arrayBuffer()], { type: 'text/javascript' })); try { return await import(u); } finally { URL.revokeObjectURL(u); } };
  const ort = await module('ort.wasm.min.mjs'), { Tilawa } = await module('tilawa.mjs');
  const glue = URL.createObjectURL(new Blob([await (await file('ort-wasm-simd-threaded.mjs')).arrayBuffer()], { type: 'text/javascript' }));
  ort.env.wasm.numThreads = 1; ort.env.wasm.wasmPaths = { mjs: glue }; ort.env.wasm.wasmBinary = await (await file('ort-wasm-simd-threaded.wasm')).arrayBuffer();
  const host = {
    platform: 'web', app: 'hifz', backend: 'onnxruntime-web/wasm',
    loadModel: async f => ort.InferenceSession.create(new Uint8Array(await (await file(/verifier/.test(f.key) ? 'verifier.onnx' : 'stream.onnx')).arrayBuffer()), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' }),
    async run(session, feeds) {
      const input = {};
      for (const t of feeds) input[t.name] = new ort.Tensor(t.type, t.type === 'int64' ? new BigInt64Array(t.data) : new Float32Array(t.data), t.dims);
      return Object.entries(await session.run(input)).map(([name, t]) => ({ name, type: t.type, dims: [...t.dims], data: t.data.buffer.slice(t.data.byteOffset, t.data.byteOffset + t.data.byteLength) }));
    },
    release: session => session.release(),
    loadText: async () => { const t = await (await file('reference.json')).text(); words = new Map(JSON.parse(t).packedAyahs.map(a => [`${a[0]}:${a[1]}`, a[2].length])); return t; },
  };
  return Tilawa.create({ telemetry: false }, host);  // no usage counts go to the engine's makers
}

// open -> sound, sound, ... -> end. Answers: 'at' whenever the place changes, 'progress' in seconds listened to, then 'heard'.
let session, engine, words, loud, heard = 0, events = [], last = '';
function keep(list) {
  for (const e of list) {
    if (e.type === 'checker') { events.push(e); continue; }
    if (e.type !== 'position' || e.state !== 'locked' || !e.observed[0]) continue;
    const { word: { surah, ayah, word }, confidence: fit, span } = e.observed[0], now = `${surah}:${ayah}:${word}`, since = span?.start && { surah: span.start.surah, ayah: span.start.ayah };  // since: where the present match starts, which shows a leap
    const of = words.get(`${surah}:${ayah}`) || null; events.push({ type: e.type, state: e.state, timeMs: e.timeMs, observed: [{ word: { surah, ayah, word, of }, fit, since }] });
    if (now !== last) { last = now; postMessage({ type: 'at', surah, ayah, word, of, t: e.timeMs / 1000, fit, since }); }
  }
}
const steps = {
  async open(m) { engine = await start(m.folder, m.store); session = engine.startMemorization({ from: m.from, to: m.to }); postMessage({ type: 'ready' }); },
  async sound({ sound, rate }) {
    loud ??= loudness(rate); loud.push(sound);
    for (let i = 0, n = 0, step = Math.round(rate * PIECE); i < sound.length; i += step, n++) {
      const piece = sound.subarray(i, i + step); keep(await session.pushAudio(piece, rate)); heard += piece.length / rate;
      if (n % SAY_EVERY === 0) postMessage({ type: 'progress', done: heard });
    }
  },
  async end() { keep(await session.end()); postMessage({ type: 'heard', events, seconds: heard, pauses: loud ? quietSpells(loud.frames()) : [] }); },
};
let queue = Promise.resolve(), broken = false;  // one thing at a time, in the order asked
self.onmessage = ({ data: m }) => { queue = queue.then(() => (broken ? null : steps[m.type]?.(m))).catch(e => { broken = true; postMessage({ type: 'failed', message: e.message }); }); };
