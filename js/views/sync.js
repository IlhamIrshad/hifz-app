// Setting up a device, and seeing whether it is up to date.
import { el, fill, toast } from '../util.js';
import { OWNER, REPO, connect, device, disconnect, downloadPages, installed, isApple, onStatus, syncNow } from '../device.js';

const NEW_KEY = `https://github.com/settings/personal-access-tokens/new?${new URLSearchParams({ name: 'Hifz app', description: `Lets the Hifz app sync with ${REPO}`, target_name: OWNER, expires_in: '365', contents: 'write' })}`;
const ago = t => { if (!t) return 'never'; const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : new Date(t).toLocaleString(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' }); };

function setup(root) {
  if (isApple && !installed && !sessionStorage.browser) {
    fill(root, el('h1', {}, 'Put Hifz on your Home Screen first'),
      el('p', { class: 'lede' }, 'On an iPhone, the app on your Home Screen keeps its own storage, separate from Safari. So add it first, and set it up from there.'),
      el('ol', { class: 'steps' }, [el('li', {}, 'Tap the Share button in Safari.'), el('li', {}, 'Choose “Add to Home Screen”, then Add.'), el('li', {}, 'Open Hifz from your Home Screen and carry on there.')]),
      el('button', { onclick: () => { sessionStorage.browser = '1'; render(root); } }, 'Use it in Safari instead'));
    return;
  }
  const input = el('input', { type: 'password', id: 'key', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: 'github_pat_…' });
  const problem = el('div'), go = el('button', { class: 'primary', onclick: async () => {
    const key = input.value.trim();
    if (!key) { input.focus(); return; }
    go.disabled = true; go.textContent = 'Connecting…'; fill(problem);
    try { await connect(key); input.value = ''; downloadPages(); toast('Connected'); if (location.hash === '#/today') dispatchEvent(new HashChangeEvent('hashchange')); else location.hash = '#/today'; }
    catch (e) { fill(problem, el('p', { class: 'notice block' }, e.message)); go.disabled = false; go.textContent = 'Connect'; }
  } }, 'Connect');
  fill(root, el('h1', {}, device.api ? 'Connect again' : 'Set up this device'),
    el('p', { class: 'lede' }, `Your history and the mushaf pages are kept in your private GitHub repository, ${REPO}. This device needs a key that opens that repository and nothing else.`),
    el('ol', { class: 'steps' }, [
      el('li', {}, [el('a', { href: NEW_KEY, target: '_blank', rel: 'noopener' }, 'Create a key on GitHub'), el('br'),
        `Under Repository access, choose “Only select repositories” and pick ${REPO}. Under Permissions, give Contents “Read and write”. Then generate the key and copy it.`]),
      el('li', {}, [el('label', { for: 'key' }, 'Paste the key here. It stays on this device.'), el('div', { class: 'picker-row', style: 'margin-top:8px' }, [input, go]), problem]),
    ]));
}

export async function render(root) {
  const page = el('div');
  fill(root, page);
  if (!device.key) { setup(page); return; }
  const draw = () => {
    if (!page.isConnected) { stop(); return; }
    const { pages: p, status, message, waiting } = device;
    const words = { syncing: 'Syncing…', offline: 'Offline. Everything you do is saved on this device and will sync when there is internet.', later: message, problem: message, idle: waiting ? 'Some changes are waiting to be sent.' : 'Up to date.' }[status] || '';
    fill(page, el('h1', {}, 'Sync'),
      el('p', { class: `notice ${status === 'problem' ? 'block' : status === 'idle' && !waiting ? 'ok' : ''}` }, words),
      el('dl', { class: 'facts' }, [el('dt', {}, 'Last synced'), el('dd', {}, ago(device.last)), el('dt', {}, 'This device'), el('dd', {}, device.id), el('dt', {}, 'Entries in your history'), el('dd', {}, device.log.byId.size.toLocaleString())]),
      el('div', { class: 'actions' }, [el('button', { class: 'primary', disabled: status === 'syncing', onclick: () => syncNow() }, 'Sync now'),
        el('button', { onclick: async () => { if (confirm('Replace this device’s key? Your history stays on the device.')) { await disconnect(); render(root); } } }, 'Replace key')]),
      el('h2', {}, 'Mushaf pages on this device'),
      el('p', {}, p.have >= p.total ? `All ${p.total} pages are saved, so the app works fully offline.` : `${p.have} of ${p.total} pages saved. The full set is about 140 MB; Wi-Fi is best.`),
      p.have < p.total ? el('progress', { max: p.total, value: p.have }) : null,
      p.problem ? el('p', { class: 'notice' }, `Stopped: ${p.problem}`) : null,
      p.have < p.total ? el('div', { class: 'actions' }, [el('button', { disabled: p.busy, onclick: () => downloadPages() }, p.busy ? 'Downloading… keep the app open' : 'Download the rest')]) : null,
      el('h2', {}, 'A copy for yourself'),
      el('div', { class: 'actions' }, [el('button', { onclick: () => {
        const text = JSON.stringify([...device.log.events()].sort((a, b) => a.at - b.at), null, 1), url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
        el('a', { href: url, download: `hifz-history-${new Date().toISOString().slice(0, 10)}.json` }).click(); setTimeout(() => URL.revokeObjectURL(url), 60000);
      } }, 'Save my history as a file')]));
  };
  const stop = onStatus(draw);
  draw();
}
