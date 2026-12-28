// Listens to one recording, away from the screen's own thread, with the Tilawa engine (MIT licence, see NOTICE.md next
// to its files). Everything runs on this device: the only files it opens are the engine's own, already downloaded.
import { silences } from '../core/listening.js';
const RATE = 16000, CHUNK = RATE / 2, SAY_EVERY = 4;  // half a second of sound at a time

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
    loadText: async () => (await file('reference.json')).text(),
  };
  return Tilawa.create({ telemetry: false }, host);  // no usage counts go to the engine's makers
}

self.onmessage = async ({ data: m }) => {
  try {
    const engine = await start(m.folder, m.store), session = engine.startMemorization({ from: m.from, to: m.to });
    const events = [], keep = list => { for (const e of list) if (e.type === 'checker' || (e.type === 'position' && e.state === 'locked')) events.push(e.type === 'checker' ? e : { type: e.type, state: e.state, timeMs: e.timeMs, observed: e.observed.slice(0, 1).map(o => ({ word: o.word })) }); };
    for (let i = 0, n = 0; i < m.sound.length; i += CHUNK, n++) {
      keep(await session.pushAudio(m.sound.subarray(i, i + CHUNK), RATE));
      if (n % SAY_EVERY === 0) postMessage({ type: 'progress', done: i / m.sound.length });
    }
    keep(await session.end());
    postMessage({ type: 'heard', events, pauses: silences(m.sound, RATE) });
  } catch (e) { postMessage({ type: 'failed', message: e.message }); }
};
