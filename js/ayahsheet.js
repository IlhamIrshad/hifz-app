// A sheet about one ayah: the verses it is easily mixed up with, and a note. It is also where you say which verse you
// jumped to: then a tap on a verse chooses it.
import { cueView } from './mushaf.js';
import { META, api, el, fill, toast } from './util.js';
import { device } from './device.js';

let loading = null;
export const similarTable = () => (device.api.mushaf.similar ? Promise.resolve() : loading ??= fetch('data/similar.json').then(r => { if (!r.ok) throw new Error('The list of similar verses could not be opened.'); return r.json(); }).then(t => { device.api.mushaf.similar = t; }).finally(() => { loading = null; }));

const crop = c => el('div', { class: 'crop' }, cueView({ kind: 'ayah', ayah: c.ayah, page: c.page }));
// "107:3", "107 3" or "ma'un 3"
const plain = s => s.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');
export function readRef(text) {
  const n = /^\s*(\d{1,3})\s*[:\s.]\s*(\d{1,3})\s*$/.exec(text); let s = null, a = 0;
  if (n) { s = META.surahs[+n[1] - 1]; a = +n[2]; }
  else { const w = /^(.*?)\s*(\d{1,3})\s*$/.exec(text); if (w && plain(w[1])) { const hits = META.surahs.filter(x => plain(x.name).includes(plain(w[1]))); s = hits.find(x => plain(x.name).replace(/^(al|an|as|ash|at|ad|adh|ar|az)/, '') === plain(w[1])) || hits[0]; a = +w[2]; } }
  return s && a >= 1 && a <= s.ayahs ? `${s.id}:${a}` : null;
}

// ask: 'jump' to choose a verse; the promise gives its ref, '' for "not sure", or null when closed without choosing.
// heard: the verse the second listener heard them go to. It comes first.
export async function ayahSheet(ref, { ask = null, chosen = null, heard = null } = {}) {
  await similarTable();
  const a = await api(`/api/ayah-sheet?ref=${encodeURIComponent(ref)}`);
  if (heard && heard !== a.ref) {
    const had = a.similar.list.find(v => v.ref === heard), [c] = had ? [had.crop] : await api(`/api/crops?refs=${heard}`);
    a.similar.list = [{ ref: heard, name: c.ayah.name, crop: c, why: `heard in your recording${had ? `, ${had.why}` : ''}`, heard: true }, ...a.similar.list.filter(v => v !== had)];
  }
  return new Promise(done => {
    let picked = chosen;
    const list = el('div', { class: 'verses' }), other = el('input', { type: 'text', placeholder: 'For example 107:3, or al-Ma’un 3', 'aria-label': 'Another verse', autocapitalize: 'off', autocomplete: 'off' }), found = el('div');
    const note = el('textarea', { rows: 3, maxlength: 500, placeholder: 'What tells them apart, or anything that helps', 'aria-label': `Note on ${a.name} ${a.ref}` }); note.value = a.note?.text || '';
    const choose = r => { picked = picked === r ? null : r; draw(); };
    const verse = v => ask ? el('button', { class: 'verse', 'aria-pressed': picked === v.ref, onclick: () => choose(v.ref) }, [el('span', { class: 'verse-top' }, [el('b', {}, `${v.name} ${v.ref}`), el('small', {}, v.why)]), crop(v.crop)])
      : el('a', { class: 'verse', href: `#/page/${v.crop.ayah.page}` }, [el('span', { class: 'verse-top' }, [el('b', {}, `${v.name} ${v.ref}`), el('small', {}, v.why)]), crop(v.crop)]);
    const extra = [];  // verses typed in
    function draw() {
      fill(list, a.similar.close || !a.similar.list.length || a.similar.list[0].heard ? null : el('p', { class: 'muted small-note' }, 'Nothing is very close to this one. These are the nearest.'), [...a.similar.list, ...extra.filter(x => !a.similar.list.some(y => y.ref === x.ref))].map(verse),
        !a.similar.list.length ? el('p', { class: 'muted small-note' }, 'No other verse is close to this one.') : null);
      if (ask) { save.textContent = picked ? `Save: ${picked}` : 'Save'; }
    }
    other.addEventListener('input', async () => {
      const r = readRef(other.value); fill(found);
      if (!r || r === a.ref) return;
      const [c] = await api(`/api/crops?refs=${r}`); if (readRef(other.value) !== r) return;
      fill(found, el('button', { class: 'verse', onclick: () => { extra.push({ ref: r, name: c.ayah.name, why: 'you chose it', crop: c }); picked = r; other.value = ''; fill(found); draw(); } }, [el('span', { class: 'verse-top' }, [el('b', {}, `${c.ayah.name} ${r}`), el('small', {}, 'tap to choose')]), crop(c)]));
    });
    const keepNote = async () => { const text = note.value.trim(), w = ask ? picked : a.note?.with || null; if (text !== (a.note?.text || '') || (text && (w || null) !== (a.note?.with || null))) { await api('/api/note', { method: 'PUT', body: { ref: a.ref, text, with: w } }); return true; } return false; };
    const save = el('button', { class: 'btn primary', onclick: async () => { try { const n = await keepNote(); if (!ask) toast(n ? 'Note saved' : 'Nothing changed'); close(ask ? picked || '' : null); } catch (e) { toast(e.message, 'error'); } } }, 'Save');
    const box = el('div', { class: 'fullpage sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': `${a.name} ${a.ref}` }, [
      el('div', { class: 'big-top' }, [el('button', { class: 'small', 'aria-label': 'Close', onclick: () => close(null) }, '✕'), el('b', {}, `${a.name} ${a.ref}`), save]),
      el('div', { class: 'sheet-body' }, [crop(a.crop),
        el('h2', {}, ask ? 'Where did you jump to?' : 'Easily mixed up with'), list,
        ask ? [el('label', { class: 'field' }, [el('span', {}, 'Another verse'), other]), found, el('button', { class: 'plainrow', onclick: () => { picked = null; close(''); } }, 'I’m not sure')] : null,
        el('h2', {}, 'Your note'), note, ask ? null : el('a', { class: 'quiet-link', href: `#/page/${a.crop.ayah.page}` }, `See page ${a.crop.ayah.page}`), a.others.length ? el('ul', { class: 'later plain' }, a.others.map(n => el('li', {}, [el('b', {}, `${n.name} ${n.ref}`), el('span', {}, n.text)]))) : null].flat().filter(Boolean))]);
    const keys = e => { if (e.key === 'Escape') { e.stopImmediatePropagation(); close(null); } }, gone = () => close(null);
    let open = true;
    function close(r) { if (!open) return; open = false; removeEventListener('keydown', keys, true); removeEventListener('hashchange', gone); box.remove(); if (!document.querySelector('.fullpage')) document.documentElement.classList.remove('has-sheet'); done(r); }
    addEventListener('keydown', keys, true); addEventListener('hashchange', gone);
    draw(); document.body.append(box); document.documentElement.classList.add('has-sheet'); box.querySelector('button').focus({ preventScroll: true });
  });
}
export const pickJump = (ref, chosen, heard) => ayahSheet(ref, { ask: 'jump', chosen, heard });
