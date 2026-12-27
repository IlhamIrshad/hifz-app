// Sync through a private GitHub repository. Each device writes only its own files, events/<device>/<month>.json,
// so devices never overwrite each other; every device reads everyone's. Nothing here touches the screen or
// storage: the caller saves `memory` after it has safely stored the events.
export class SyncError extends Error {
  constructor(kind, message) { super(message); this.kind = kind; }  // offline | key | missing | busy | other
}

const RAW = 'application/vnd.github.raw+json', JSON_TYPE = 'application/vnd.github+json';
const EVENT_FILE = /^events\/([^/]+)\/\d{4}-\d\d\.json$/;
const month = at => new Date(at).toISOString().slice(0, 7);
const toBase64 = text => {
  const bytes = new TextEncoder().encode(text);
  let s = '';
  for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(s);
};
const pause = ms => new Promise(r => setTimeout(r, ms));

export class GitHubSync {
  // memory: {etag, tree: {path: sha}, read: {path: sha}, sent: {path: {text, sha}}} kept between runs
  constructor({ owner, repo, key, base = 'https://api.github.com', fetch = globalThis.fetch.bind(globalThis), memory = {}, wait = pause, patience = 20000 }) {
    Object.assign(this, { owner, repo, key, base, fetch, wait, patience });
    this.memory = { etag: null, tree: {}, read: {}, sent: {}, ...memory };
  }

  async #call(path, { method = 'GET', accept = JSON_TYPE, body, etag, allow = [] } = {}) {
    let res;
    const giveUp = new AbortController(), timer = setTimeout(() => giveUp.abort(), this.patience);  // signal but no data: no answer ever comes
    try {
      res = await this.fetch(`${this.base}/repos/${this.owner}/${this.repo}${path}`, {
        method, cache: 'no-store', signal: giveUp.signal, body: body && JSON.stringify(body),
        headers: { Accept: accept, Authorization: `Bearer ${this.key}`, 'X-GitHub-Api-Version': '2022-11-28', ...(etag ? { 'If-None-Match': etag } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      });
    } catch { throw new SyncError('offline', 'No internet connection'); } finally { clearTimeout(timer); }
    if (res.ok || allow.includes(res.status)) return res;
    if (res.status === 401) throw new SyncError('key', 'GitHub did not accept the access key. It may have expired: paste a new one.');
    if (res.status === 404) throw new SyncError('missing', `This key can't open ${this.owner}/${this.repo}. Check that it was given access to that repository.`);
    if (res.status === 429 || (res.status === 403 && (res.headers.get('retry-after') || res.headers.get('x-ratelimit-remaining') === '0'))) throw new SyncError('busy', 'GitHub asked us to slow down; trying again later.');
    if (res.status === 403) throw new SyncError('key', 'This key is not allowed to do that. It needs "Contents: Read and write" on the repository.');
    throw new SyncError('other', `GitHub answered ${res.status}`);
  }

  // Is the key good, and is the repository private?
  async check() {
    const r = await (await this.#call('')).json();
    if (r.private !== true) throw new SyncError('missing', `${this.owner}/${this.repo} is public. Your history should only go to a private repository.`);
    return r;
  }

  async #refreshTree() {
    const res = await this.#call('/git/trees/main?recursive=1', { etag: this.memory.etag, allow: [304] });
    if (res.status === 304) return;
    const t = await res.json();
    if (t.truncated) throw new SyncError('other', 'The repository has too many files to list');
    this.memory.tree = Object.fromEntries(t.tree.filter(x => x.type === 'blob').map(x => [x.path, x.sha]));
    this.memory.etag = res.headers.get('etag');
  }

  async file(path) {  // the raw contents of a file listed in the tree
    if (!this.memory.tree[path]) await this.#refreshTree();
    const sha = this.memory.tree[path];
    if (!sha) throw new SyncError('missing', `${path} is not in ${this.repo}`);
    return this.#call(`/git/blobs/${sha}`, { accept: RAW });
  }

  // Ask a job in the repository to run now.
  async dispatch(type, payload) { await this.#call('/dispatches', { method: 'POST', body: { event_type: type, client_payload: payload } }); }

  // Events in files that changed since they were last read. Call `done()` once they are safely stored.
  async pull() {
    await this.#refreshTree();
    const paths = Object.keys(this.memory.tree).filter(p => EVENT_FILE.test(p) && this.memory.read[p] !== this.memory.tree[p]);
    const events = [], read = {};
    for (let i = 0; i < paths.length; i += 6) {
      await Promise.all(paths.slice(i, i + 6).map(async p => {
        const sha = this.memory.tree[p], list = await (await this.file(p)).json();
        if (Array.isArray(list)) events.push(...list);
        read[p] = sha;
      }));
    }
    return { events, done: () => Object.assign(this.memory.read, read) };
  }

  static files(device, own) {  // this device's events as {path: text}
    const by = {};
    for (const e of own) (by[`events/${device}/${month(e.at)}.json`] ||= []).push(e);
    return Object.fromEntries(Object.entries(by).map(([p, list]) => [p, `[\n${list.sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1)).map(e => JSON.stringify(e)).join(',\n')}\n]\n`]));
  }
  // Changed since it was last sent, or no longer online (the repository was emptied or put back to an older state).
  unsent(device, own) {
    return Object.entries(GitHubSync.files(device, own)).filter(([p, text]) => this.memory.sent[p]?.text !== text || this.memory.tree[p] !== this.memory.sent[p].sha);
  }

  // Send this device's changed files. `mergeBack` takes in anything a file held that we didn't know.
  async push(device, ownEvents, mergeBack) {
    for (const [path] of this.unsent(device, ownEvents())) {
      for (let attempt = 0; ; attempt++) {
        const text = GitHubSync.files(device, ownEvents())[path];
        const res = await this.#call(`/contents/${path}`, { method: 'PUT', allow: [409, 422],
          body: { message: `Sync ${device}`, branch: 'main', content: toBase64(text), ...(this.memory.tree[path] ? { sha: this.memory.tree[path] } : {}) } });
        if (res.ok) {
          const { content } = await res.json();
          this.memory.tree[path] = this.memory.read[path] = content.sha;
          this.memory.sent[path] = { text, sha: content.sha };
          this.memory.etag = null;
          break;
        }
        // another device was writing at that moment, or our idea of the file is out of date
        if (attempt === 6) throw new SyncError('busy', 'GitHub is busy; trying again later.');
        await this.wait(200 * 2 ** attempt * (0.5 + Math.random()));
        this.memory.etag = null;
        await this.#refreshTree();
        if (this.memory.tree[path] && this.memory.read[path] !== this.memory.tree[path]) {
          await mergeBack(await (await this.file(path)).json());
          this.memory.read[path] = this.memory.tree[path];
        }
      }
    }
  }
}
