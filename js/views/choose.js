// Add: what comes next, what is lined up after it, or a surah, page or juz of your own choice.
import { loadLines } from '../charts.js';
import { pageView } from '../mushaf.js';
import { META, api, el, fill, fmtDate, toast } from '../util.js';
import { pagesText, plural } from '../../core/streak.js';
import { scheduleButtons } from './add.js';

const span = p => ({ start: p.start.ref, end: p.end.ref });
const put = items => api('/api/queue', { method: 'PUT', body: { items } });
const surahRange = s => ({ start: `${s.id}:1`, end: `${s.id}:${s.ayahs}` });

export async function reciteNew(range, button) {
  button.disabled = true;
  try { location.hash = `#/review/${encodeURIComponent((await api('/api/add', { method: 'POST', body: { ...range, resume: true } })).passage_id)}`; }
  catch (e) { toast(e.message, 'error'); button.disabled = false; }
}
// Does it fit? In words; the chart is there for whoever wants it.
function verdict(p) {
  const limit = p.budget_pages + 0.25, over = p.forecast.filter(f => f.with_new > limit), before = p.forecast.filter(f => f.current > limit).length;  // a line or three over is no different
  if (!over.length) return el('p', { class: 'fit' }, `Fits your ${p.budget_pages} pages a day`);
  const peak = over.reduce((a, b) => (b.with_new > a.with_new ? b : a));
  if (over.length <= before) return el('p', { class: 'fit over' }, `Your days are already over ${p.budget_pages} pages at times. This adds a little more.`);
  return el('p', { class: 'fit over' }, `Goes over your ${p.budget_pages} pages on ${plural(over.length, 'day')} of the next ${p.forecast.length}, up to ${peak.with_new.toFixed(1)} on ${fmtDate(peak.date, { weekday: 'long', day: 'numeric', month: 'long' })}. Lining it up spreads it out.`);
}
const chart = p => el('details', { class: 'plan' }, [el('summary', {}, 'See the forecast'), el('p', { class: 'muted' }, 'Pages the planner would schedule each day if every review passed, with no daily cap.'),
  loadLines(p.forecast, p.budget_pages, [{ key: 'current', label: 'Now', color: 'var(--series-1)' }, { key: 'with_new', label: 'With this', color: 'var(--series-2)' }])]);

export async function render(root, params) {
  const q = Object.fromEntries(params);
  if (q.surah) return selection(root, surahRange(META.surahs[q.surah - 1]));
  if (q.page || q.start) return selection(root, q.page ? { page: +q.page } : { start: q.start, end: q.end || q.start });
  return front(root);
}

// ------------------------------------------------------------------ one selection
async function selection(root, range) {
  let p;
  try { p = await api(`/api/add/preview?${new URLSearchParams(range)}`); } catch (e) { fill(root, el('div', { class: 'home' }, [el('p', { class: 'crumbs' }, el('a', { href: '#/add' }, '‹ Add')), el('h1', {}, 'That isn’t a range'), el('p', { class: 'notice block' }, e.message)])); return; }
  const s = META.surahs[p.start.surah - 1], whole = p.start.surah === p.end.surah && p.start.ayah === 1 && p.end.ayah === s.ayahs, there = { start: p.start.ref, end: p.end.ref }, redraw = () => selection(root, there);
  const title = whole ? s.name : range.page ? `Page ${range.page}` : p.start.surah === p.end.surah ? `${s.name} ${p.start.ref} to ${p.end.ayah}` : `${p.start.name} ${p.start.ref} to ${p.end.name} ${p.end.ref}`;
  const covers = [whole || !range.page ? (p.start.page === p.end.page ? `Page ${p.start.page}` : `Pages ${p.start.page} to ${p.end.page}`) : `${p.start.name} ${p.start.ref} to ${p.end.name} ${p.end.ref}`, p.new_count ? `${plural(p.new_count, 'new ayah')}, ${pagesText(p.new_pages)}` : null, p.already ? `${p.already} already in your schedule` : null, p.paused ? `${p.paused} paused` : null].filter(Boolean).join('. ');
  const go = el('button', { class: 'btn primary big', disabled: !!p.blocked, onclick: () => reciteNew(there, go) }, 'Recite and add');
  const later = el('button', { class: 'big', onclick: async () => {
    later.disabled = true;
    try { const { listed } = await api('/api/next'); await put([...listed.map(span), there]); toast(`Lined up ${title}`); location.hash = '#/add'; } catch (e) { toast(e.message, 'error'); later.disabled = false; }
  } }, 'Put it in Up next');
  const sheets = el('div', { class: 'sheets covered' }, p.pages.slice(0, 3).map(pg => pageView(pg, { label: `p. ${pg.page}`, focus: new Set(pg.ayahs.filter(a => a.selected).map(a => a.id)), classes: a => (a.selected ? [a.in_schedule ? 'sched' : 'sel'] : []) })));
  const show = el('button', { onclick: () => { show.textContent = sheets.classList.toggle('covered') ? 'Show the text' : 'Cover the text'; } }, 'Show the text');
  fill(root, el('div', { class: 'home' }, [
    el('p', { class: 'crumbs' }, el('a', { href: '#/add' }, '‹ Add')), el('h1', {}, title), el('p', { class: 'lede' }, `${covers}.`),
    p.new_count ? verdict(p) : null, p.blocked ? el('p', { class: 'notice block' }, p.blocked) : null,
    p.new_count ? go : null, p.new_count ? later : null,
    p.new_count ? el('p', { class: 'muted small-note' }, 'Recite it once from memory. That grade is each ayah’s first review.') : null,
    p.already || p.paused ? el('div', { class: 'actions manage' }, scheduleButtons(p, there, redraw)) : null,
    p.new_count ? chart(p) : null, changeRange(p),
    el('div', { class: 'sheet-top' }, [el('span', { class: 'muted' }, p.pages.length > 3 ? `The first 3 of ${p.pages.length} pages` : plural(p.pages.length, 'page')), show]), sheets,
  ]));
}
function changeRange(p) {
  const pick = (side, a) => { const s = el('select', { 'aria-label': `${side} surah` }, META.surahs.map(x => el('option', { value: x.id, selected: x.id === a.surah }, `${x.id}. ${x.name}`))), n = el('input', { type: 'number', min: 1, value: a.ayah, 'aria-label': `${side} ayah` }); s.addEventListener('change', () => { n.value = side === 'From' ? 1 : META.surahs[s.value - 1].ayahs; }); return [s, n]; };
  const from = pick('From', p.start), to = pick('To', p.end), row = (t, x) => el('label', { class: 'field' }, [el('span', {}, t), el('div', { class: 'picker-row' }, x)]);
  return el('details', { class: 'plan' }, [el('summary', {}, 'Change the range'), el('div', { class: 'form-grid' }, [row('From', from), row('To', to)]),
    el('div', { class: 'actions' }, el('button', { onclick: () => { location.hash = `#/add?${new URLSearchParams({ start: `${from[0].value}:${from[1].value}`, end: `${to[0].value}:${to[1].value}` })}`; } }, 'Use this range'))]);
}

// ------------------------------------------------------------------ the front of Add
async function front(root) {
  const [n, o] = [await api('/api/next'), await api('/api/overview')], first = n.pieces[0], redraw = () => front(root);
  const p = first && await api(`/api/add/preview?${new URLSearchParams(span(first))}`);
  const go = el('button', { class: 'btn primary big', onclick: () => reciteNew(span(first), go) }, 'Recite and add');
  const line = async (items, done) => { try { await put([...n.listed.map(span), ...items]); toast(done); redraw(); } catch (e) { toast(e.message, 'error'); } };
  const juz = (n.backwards ? [...o.juz].reverse() : o.juz).filter(j => j.on < j.ayahs), working = juz.find(j => j.on) || juz[0], after = juz.filter(j => j !== working && (n.backwards ? j.juz < working?.juz : j.juz > working?.juz))[0];
  const suggest = [working && [working, working.on ? `the rest of juz ${working.juz}` : `juz ${working.juz}`], after && [after, `juz ${after.juz}`]].filter(Boolean);
  fill(root, el('div', { class: 'home' }, [
    el('h1', {}, 'Add'),
    first ? el('section', { class: 'next' }, [el('small', {}, n.listed.length ? `Next in your list${n.starts ? `, starting juz ${n.starts}` : ''}` : n.starts && n.from ? `Next, juz ${n.starts}` : n.from && n.from !== first.start.name ? `Carry on from ${n.from}` : 'Carry on'), el('h2', {}, first.name), el('p', {}, `${plural(first.ayahs, 'ayah')}, ${first.length}`), verdict(p), go, el('a', { class: 'quiet-link', href: `#/add?${new URLSearchParams(span(first))}` }, 'Look at it first')])
      : el('section', { class: 'next' }, [el('h2', {}, 'The whole mushaf is in your schedule'), el('p', {}, 'There is nothing left to add.')]),
    el('section', {}, [el('h2', { class: 'split' }, ['Up next', n.listed.length ? el('span', {}, `${plural(n.left, 'piece')} lined up`) : null]),
      n.listed.length ? el('ul', { class: 'later plain' }, n.pieces.slice(1).map(x => el('li', {}, [el('b', {}, x.name), el('span', {}, x.length)]))) : null,
      el('p', { class: 'muted small-note' }, !n.listed.length ? 'Line up what you already know. Today then offers one piece at a time, only when your days have room.' : n.room.ok ? 'There is room today, so Today is offering the next piece.' : n.room.why),
      el('div', { class: 'actions' }, suggest.filter(([j]) => !n.listed.length || !covered(n, o, j)).map(([j, t]) => el('button', { onclick: () => line([{ juz: j.juz }], `Lined up ${t}`) }, `Line up ${t}`))),
      n.listed.length ? editor(n, redraw) : null]),
    el('section', {}, [el('h2', {}, 'Or choose'), finder(o, n.backwards)]),
  ]));
}
const covered = (n, o, j) => { const a = j.pages[0].page, b = j.pages.at(-1).page; return n.listed.some(x => x.start.page >= a && x.end.page <= b); };

function editor(n, redraw) {
  const save = async list => { try { await put(list.map(span)); redraw(); } catch (e) { toast(e.message, 'error'); } }, box = el('details', { class: 'plan', open: editor.open }, el('summary', {}, 'Change the list'));
  box.addEventListener('toggle', () => { editor.open = box.open; });
  const small = (label, sign, list) => el('button', { class: 'small', 'aria-label': label, disabled: !list, onclick: () => save(list) }, sign), l = n.listed;
  const moved = (i, k) => { if (i + k < 0 || i + k >= l.length) return null; const c = [...l]; [c[i], c[i + k]] = [c[i + k], c[i]]; return c; };
  box.append(el('ul', { class: 'later plain edit' }, l.map((x, i) => el('li', {}, [el('b', {}, x.name), el('span', {}, [small(`Move ${x.name} up`, '↑', moved(i, -1)), small(`Move ${x.name} down`, '↓', moved(i, 1)), small(`Take ${x.name} out`, '✕', l.filter((_, k) => k !== i))])]))),
    el('div', { class: 'actions' }, el('button', { onclick: () => { if (confirm('Empty the list? Nothing already in your schedule changes.')) save([]); } }, 'Empty the list')));
  return box;
}

// Search, and every juz with its surahs.
const plainName = s => s.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');
function finder(o, backwards) {
  const input = el('input', { type: 'search', placeholder: 'Surah, page or juz', 'aria-label': 'Find a surah, page or juz', enterkeyhint: 'search', autocomplete: 'off' }), out = el('div'), on = new Map(o.surahs.map(s => [s.id, s]));
  const say = s => { const x = on.get(s.id); return !x ? 'not added' : x.on === s.ayahs ? 'added' : `${x.on} of ${s.ayahs} ayahs`; }, mark = s => { const x = on.get(s.id); return el('i', { class: `mark ${!x ? '' : x.on === s.ayahs ? 'full' : 'part'}`, 'aria-hidden': 'true' }); };
  const row = s => el('li', {}, el('a', { href: `#/add?surah=${s.id}` }, [mark(s), el('b', {}, `${s.id}. ${s.name}`), el('span', {}, say(s))]));
  const starts = META.juz_starts.map(([a, b]) => META.surahs[a - 1].first_ayah + b - 1), inJuz = n => META.surahs.filter(s => s.first_ayah < (starts[n] ?? Infinity) && s.first_ayah + s.ayahs - 1 >= starts[n - 1]);
  const juzRow = j => { const body = el('div'), d = el('details', { class: 'juz' }, [el('summary', {}, [el('b', {}, `Juz ${j.juz}`), el('span', {}, j.on === j.ayahs ? 'complete' : j.on ? `${j.complete} of ${j.surahs} surahs` : 'not started')]), body]);
    d.addEventListener('toggle', () => { if (d.open && !body.firstChild) body.append(el('ul', { class: 'later' }, inJuz(j.juz).map(row))); }); return d; };
  const draw = () => {
    const t = input.value.trim(), n = +t.replace(/^\D+/, ''), word = plainName(t.replace(/\d+/g, ''));
    if (!t) { fill(out, (backwards ? [...o.juz].reverse() : o.juz).map(juzRow)); return; }
    const list = [];
    if (n && 'page'.startsWith(word) && n >= META.first_page && n <= META.last_page) list.push(el('li', {}, el('a', { href: `#/add?page=${n}` }, [el('b', {}, `Page ${n}`), el('span', {}, '›')])));
    if (n && 'surah'.startsWith(word) && n <= 114) list.push(row(META.surahs[n - 1]));
    if (word && !'page'.startsWith(word) && !'juz'.startsWith(word)) list.push(...META.surahs.filter(s => plainName(s.name).includes(word)).slice(0, 12).map(row));
    fill(out, list.length ? el('ul', { class: 'later' }, list) : null, n >= 1 && n <= 30 && 'juz'.startsWith(word) ? juzRow(o.juz[n - 1]) : null, !list.length && !(n >= 1 && n <= 30) ? el('p', { class: 'muted' }, 'Nothing found. Try a surah name, or a number.') : null);
  };
  input.addEventListener('input', draw); draw();
  return el('div', { class: 'finder' }, [input, out]);
}
