// The goal's latest answer, kept on this device so that it shows at once, and worked out again when something changed.
import { device } from './device.js';
import * as store from './store.js';

let worker = null, busy = null, last = null;  // last: {key, result, days: {day: finish}}
const NOT = new Set(['draft', 'plan', 'reminders', 'note', 'pair', 'pick', 'heard']);  // entries that change nothing about it
const keyNow = () => { let n = 0, at = 0; for (const e of device.log.events()) if (!NOT.has(e.type)) { n++; at = Math.max(at, e.at); } return `1|${device.api.day()}|${n}|${at}`; };
async function ask(key) {
  if (!worker) { worker = new Worker(new URL('./goalworker.js', import.meta.url), { type: 'module' }); worker.first = true; }
  const mushaf = worker.first ? await store.get('mushaf') : null; worker.first = false;
  return new Promise((ok, no) => {
    worker.onmessage = ({ data }) => { if (data.key === key) data.error ? no(new Error(data.error)) : ok(data.result); };
    worker.onerror = e => { worker = null; no(new Error(e.message || 'The goal could not be worked out.')); };
    worker.postMessage({ key, mushaf, events: [...device.log.events()], day: device.api.day() });
  });
}
// The answer from before (if any) at once through `early`, and the up-to-date one as the promise's value.
export async function goalNow(early = () => {}) {
  if (!device.api.state().goal) return null;
  last ??= await store.get('goal'); const key = keyNow();
  if (last?.key === key) return withMove(last);
  if (last?.result && JSON.stringify(last.result.goal) === JSON.stringify(device.api.state().goal)) early(withMove(last));
  if (busy?.key !== key) busy = { key, work: ask(key).then(async result => { const days = Object.fromEntries(Object.entries(last?.days || {}).slice(-13)); if (last && JSON.stringify(last.result?.goal) !== JSON.stringify(result?.goal)) for (const d in days) delete days[d]; if (result) days[result.day] = result.finish; last = { key, result, days }; await store.set('goal', last); return withMove(last); }) };
  return busy.work;
}
// How the finish has moved since the last day it was worked out: 2 is two days later.
function withMove({ result, days }) {
  if (!result) return null;
  const before = Object.keys(days || {}).filter(d => d < result.day).sort().at(-1), was = before && days[before];
  return { ...result, moved: was && result.finish ? Math.round((Date.parse(result.finish) - Date.parse(was)) / 864e5) : null, since: before || null };
}
