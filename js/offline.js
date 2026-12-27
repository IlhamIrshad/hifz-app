// Gets this device's own copy of the app ready. The one rule: when there already is a copy, never wait for the
// network. A phone that shows signal but gets no data can take minutes to find out that there is no new version.
export const after = ms => new Promise(ok => setTimeout(ok, ms));

export async function readyOffline(sw, { memory, reload, firstVisit = 4000, switching = 3000 }) {
  const takenOver = () => new Promise(ok => sw.addEventListener('controllerchange', ok, { once: true }));
  const here = await sw.getRegistration(), asking = sw.register('sw.js');
  asking.catch(() => {});  // it is tried again every time the app opens
  if (here?.waiting && sw.controller) {  // an update downloaded last time: switch to it now, before anything is open
    const switched = takenOver();
    here.waiting.postMessage('use-new-version');
    await Promise.race([switched, after(switching)]);
    if (!memory.updated) { memory.updated = '1'; reload(); await new Promise(() => {}); }
  }
  delete memory.updated;
  if (here && sw.controller) return;
  const ready = takenOver();
  await Promise.race([Promise.all([asking, sw.controller || ready]), after(firstVisit)]);
}

// Tells `ready` when a new version has been downloaded while the app is open. The answer is a function that looks for
// one, at most once an hour, for an app that stays open for days.
export async function watchForUpdates(sw, ready, { every = 3600e3, now = Date.now } = {}) {
  const reg = await sw.getRegistration();
  if (!reg) return () => {};
  const offer = w => { if (w && sw.controller) ready(w); };
  offer(reg.waiting);
  reg.addEventListener('updatefound', () => { const w = reg.installing; w?.addEventListener('statechange', () => { if (w.state === 'installed') offer(w); }); });
  let last = now();
  return () => { if (now() - last < every) return; last = now(); reg.update().catch(() => {}); };
}
export async function switchTo(sw, worker, reload) {
  const switched = new Promise(ok => sw.addEventListener('controllerchange', ok, { once: true }));
  worker.postMessage('use-new-version');
  await Promise.race([switched, after(3000)]);
  reload();
}
