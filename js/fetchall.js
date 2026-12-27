// Works through a long list of downloads, a few at a time. One that fails is tried again later, after the others, so a
// short gap in the connection does no harm. It gives up when nothing gets through for a while, after `tries` failures of
// the same one, or straight away when `hopeless(error)` says that trying again won't help. Returns the error that ended it, or null.
export async function fetchAll(list, get, { workers = 5, tries = 3, wait = 1500, hopeless = () => false, stopped = () => false, sleep = ms => new Promise(ok => setTimeout(ok, ms)) } = {}) {
  const todo = [...list], failed = new Map(); let problem = null, running = 0, row = 0;
  const worker = async () => {
    for (;;) {
      if (problem || stopped()) return;
      if (!todo.length) { if (!running) return; await sleep(50); continue; }  // another may still hand one back
      const one = todo.shift(); running++;
      try { await get(one); row = 0; }
      catch (e) {
        const n = (failed.get(one) || 0) + 1; failed.set(one, n); row++;
        if (hopeless(e) || n >= tries || row >= tries * workers) problem ??= e; else { await sleep(wait * n); todo.push(one); }
      } finally { running--; }
    }
  };
  await Promise.all(Array.from({ length: workers }, worker));
  return problem;
}
// A promise that is given up on after a while: a dying connection can leave a download hanging for ever.
export const within = (promise, ms) => { let t; return Promise.race([promise, new Promise((_, no) => { t = setTimeout(() => no(new Error('The connection was too slow')), ms); })]).finally(() => clearTimeout(t)); };
