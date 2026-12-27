// One page or one surah: how strong each ayah is, what happened to it, and a button to recite it now.
import { api, el, fill, fmtDate, openBig, toast } from '../util.js';
import { pageView } from '../mushaf.js';
import { ayahSheet } from '../ayahsheet.js';
import { plural } from '../../core/streak.js';
import { STATE } from './overview.js';

const FEW = 2;  // pages drawn at once
export const page = { render: (root, n) => render(root, 'page', n) };
export const surah = { render: (root, n) => render(root, 'surah', n) };

async function render(root, kind, n) {
  const p = await api(`/api/${kind}/${n}`), first = p.pages[0].ayahs.find(a => a.state), what = kind === 'page' ? 'page' : 'surah';
  const range = kind === 'page' ? { page: p.page } : { start: `${p.surah.id}:1`, end: `${p.surah.id}:${p.ayahs}` };
  const status = !p.on ? (p.paused ? 'Paused, so it isn’t being planned.' : 'Not in your schedule yet.')
    : p.due ? `${p.due} of ${plural(p.on, 'ayah')} to revise now.` : `${STATE[p.state]}. Next due ${fmtDate(p.next, { weekday: 'long', day: 'numeric', month: 'long' })}.`;
  const recite = async e => {
    e.target.disabled = true;
    try { location.hash = `#/review/${encodeURIComponent((await api('/api/recite', { method: 'POST', body: range })).passage_id)}`; } catch (x) { toast(x.message, 'error'); e.target.disabled = false; }
  };
  // The text stays covered until asked for: seeing it first would make the recitation, and so its grade, too easy.
  const sheets = el('div', { class: 'sheets covered' });
  const look = async (id, g) => { if (g.closest('.covered')) return; try { await ayahSheet(p.pages.flatMap(x => x.ayahs).find(a => a.id === id).ref); if (root.isConnected && !document.querySelector('.fullpage')) notes((await api(`/api/${kind}/${n}`)).notes); } catch (e) { toast(e.message, 'error'); } };
  const noteBox = el('section'), notes = list => { noteBox.hidden = !list.length; fill(noteBox, el('h2', {}, 'Your notes'), el('ul', { class: 'later plain' }, list.map(x => el('li', {}, [el('b', {}, `${x.ref}${x.with ? ` and ${x.with}` : ''}`), el('span', { class: 'tip' }, x.text)])))); };
  notes(p.notes);
  const sheet = x => pageView(x, { label: kind === 'surah' ? `p. ${x.page}` : null, classes: a => (a.state ? ['st', a.state] : []), tappable: () => true, onTap: look });
  const draw = list => sheets.append(...list.map(sheet));
  const big = el('button', { onclick: () => openBig({ pages: p.pages, view: sheet }) }, 'Full screen');
  draw(p.pages.slice(0, FEW));
  const more = p.pages.length > FEW ? el('button', { onclick: () => { draw(p.pages.slice(FEW)); more.remove(); } }, `Show the other ${plural(p.pages.length - FEW, 'page')}`) : null;
  const show = el('button', { 'aria-pressed': false, onclick: () => { const on = sheets.classList.toggle('covered'); show.textContent = on ? 'Show the text' : 'Cover the text'; show.setAttribute('aria-pressed', String(!on)); } }, 'Show the text');
  const slips = h => [h.again ? plural(h.again, 'slip') : '', h.hard ? `${h.hard} Hard` : ''].filter(Boolean).join(', ') || 'no slips';
  fill(root, el('div', { class: 'home' }, [
    el('div', { class: 'crumbs' }, [el('a', { href: '#/progress' }, '‹ Progress'), el('span', {}, [
      p.before ? el('a', { class: 'btn small', href: `#/${kind}/${p.before}`, 'aria-label': `The ${what} before` }, '‹') : null, p.after ? el('a', { class: 'btn small', href: `#/${kind}/${p.after}`, 'aria-label': `The ${what} after` }, '›') : null])]),
    el('h1', {}, p.title), el('p', { class: 'lede' }, `${p.covers}. ${status}`),
    p.on ? el('button', { class: 'btn primary big', onclick: recite }, `Recite this ${what} now`) : null,
    p.on ? el('p', { class: 'muted small-note' }, `${p.on < p.ayahs ? `Only the ${plural(p.on, 'ayah')} in your schedule. ` : ''}It is graded and counts for today, like any passage.`) : null,
    p.on < p.ayahs ? el('a', { class: `btn big ${p.on ? '' : 'primary'}`, href: `#/add?${new URLSearchParams(range)}` }, p.on ? `Add the rest of this ${what}` : p.paused ? 'Resume or change' : `Add this ${what}`) : null,
    el('div', { class: 'sheet-top' }, [el('p', { class: 'key' }, ['strong', 'holding', 'due'].map(s => el('span', {}, [el('i', { class: `pg ${s}` }), STATE[s]]))), el('span', { class: 'sheet-tools' }, [show, big])]),
    el('p', { class: 'muted small-note' }, 'With the text showing, tap an ayah for similar verses and your notes.'), sheets, more, noteBox,
    p.history.length ? el('section', {}, [el('h2', {}, 'History'), el('ul', { class: 'later plain' }, p.history.slice(0, 12).map(h => el('li', {}, [el('b', {}, `${h.added ? 'Added' : 'Revised'} ${fmtDate(h.date, { day: 'numeric', month: 'long' })}`), el('span', {}, `${h.ayahs === p.ayahs ? '' : `${plural(h.ayahs, 'ayah')}, `}${slips(h)}`)])))]) : null,
  ]));
}
