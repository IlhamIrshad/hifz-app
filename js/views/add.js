// Add: choose a page or a surah:ayah range, see the forecast load with and without it, then recite and grade.
import { api, fill, el, fmtPages, labelOf, META, toast } from '../util.js';
import { loadLines } from '../charts.js';
import { pageView } from '../mushaf.js';

// pause, resume or remove what is already scheduled in this selection
export function scheduleButtons(p, q, redraw) {
  const act = (action, n, label, ask) => n ? el('button', { onclick: async () => {
    if (ask && !confirm(ask)) return;
    try {
      const r = await api('/api/schedule', { method: 'POST', body: { action, ...q } });
      const done = { pause: 'Paused', resume: 'Resumed', remove: 'Removed' }[action];
      toast(`${done} ${r.ayahs} ayah${r.ayahs === 1 ? '' : 's'}` + (r.dropped_passages ? `; ${r.dropped_passages} planned passage${r.dropped_passages === 1 ? '' : 's'} dropped` : ''));
      redraw();
    } catch (e) { toast(e.message, 'error'); }
  } }, `${label} ${n} ayah${n === 1 ? '' : 's'}`) : null;
  return [
    act('pause', p.already, 'Pause'),
    act('resume', p.paused, 'Resume'),
    act('remove', p.already + p.paused, 'Remove', 'Remove these ayahs from your schedule? Their review history is kept, but if you add them again they start afresh. To stop them for a while and keep their place, use Pause.'),
  ];
}

export async function render(root, params) {
  const st = { mode: params.get('start') ? 'range' : 'page', page: +(params.get('page') || 0) || null };
  const out = el('div');

  // page picker
  const pageInput = el('input', { type: 'number', min: META.first_page, max: META.last_page, value: st.page || '', 'aria-label': 'Mushaf page' });
  const step = k => { const v = Math.min(META.last_page, Math.max(META.first_page, (+pageInput.value || META.first_page) + k)); pageInput.value = v; preview(); };
  const pageRow = el('div', { class: 'picker-row' }, [
    el('label', { class: 'field' }, [el('span', {}, 'Page'), el('div', { class: 'picker-row' }, [
      el('button', { onclick: () => step(-1), 'aria-label': 'Previous page' }, '←'), pageInput,
      el('button', { onclick: () => step(1), 'aria-label': 'Next page' }, '→')])]),
  ]);
  pageInput.addEventListener('change', preview);

  // range picker
  const surahSelect = () => el('select', {}, META.surahs.map(s => el('option', { value: s.id }, `${s.id}. ${s.name}`)));
  const [fromS, toS] = [surahSelect(), surahSelect()];
  const [fromA, toA] = [el('input', { type: 'number', min: 1, value: 1, 'aria-label': 'From ayah' }), el('input', { type: 'number', min: 1, value: 7, 'aria-label': 'To ayah' })];
  if (params.get('start')) {
    const [s1, a1] = params.get('start').split(':'), [s2, a2] = (params.get('end') || params.get('start')).split(':');
    fromS.value = s1; fromA.value = a1; toS.value = s2; toA.value = a2;
  }
  fromS.addEventListener('change', () => { toS.value = fromS.value; fromA.value = 1; toA.value = META.surahs[fromS.value - 1].ayahs; });
  const rangeRow = el('div', { class: 'picker-row' }, [
    el('label', { class: 'field' }, [el('span', {}, 'From'), el('div', { class: 'picker-row' }, [fromS, fromA])]),
    el('label', { class: 'field' }, [el('span', {}, 'To'), el('div', { class: 'picker-row' }, [toS, toA])]),
    el('button', { onclick: preview }, 'Preview'),
  ]);

  const modeBtns = ['page', 'range'].map(m => el('button', {
    'aria-pressed': st.mode === m, onclick: () => { st.mode = m; modeBtns.forEach((b, i) => b.setAttribute('aria-pressed', ['page', 'range'][i] === m)); pageRow.hidden = m !== 'page'; rangeRow.hidden = m !== 'range'; },
  }, m === 'page' ? 'A page' : 'A surah:ayah range'));
  pageRow.hidden = st.mode !== 'page';
  rangeRow.hidden = st.mode !== 'range';

  function query() {
    if (st.mode === 'page') return pageInput.value ? { page: +pageInput.value } : null;
    return { start: `${fromS.value}:${fromA.value}`, end: `${toS.value}:${toA.value}` };
  }

  async function preview() {
    const q = query();
    if (!q) return;
    fill(out, el('p', { class: 'muted' }, [el('span', { class: 'spinner' }), ' Working out the forecast…']));
    let p;
    try { p = await api('/api/add/preview?' + new URLSearchParams(q)); } catch (e) { fill(out, el('p', { class: 'notice block' }, e.message)); return; }
    const go = el('button', { class: 'primary', disabled: !!p.blocked, onclick: async () => {
      go.disabled = true;
      try { const r = await api('/api/add', { method: 'POST', body: q }); location.hash = `#/review/${r.passage_id}`; }
      catch (e) { toast(e.message, 'error'); go.disabled = false; }
    } }, `Recite and grade ${p.new_count} new ayah${p.new_count === 1 ? '' : 's'}`);
    fill(out, 
      el('h2', {}, `${labelOf(p.start)} – ${p.end.surah}:${p.end.ayah}`),
      el('p', {}, [`${p.new_count} new ayah${p.new_count === 1 ? '' : 's'} (${fmtPages(p.new_pages)})`,
        p.already ? el('span', { class: 'muted' }, ` · ${p.already} already in the schedule (shaded)`) : '',
        p.paused ? el('span', { class: 'muted' }, ` · ${p.paused} paused`) : '',
        el('br'), el('span', { class: 'muted' }, `Added in the last 7 days: ${fmtPages(p.added_last_7_days)}${p.cap ? ` (cap ${p.cap} per week)` : ''}`)]),
      ...p.warnings.map(w => el('p', { class: 'notice' }, w)),
      p.blocked ? el('p', { class: 'notice block' }, p.blocked) : null,
      el('div', { class: 'actions' }, [p.new_count ? go : null, ...scheduleButtons(p, q, preview)]),
      el('h2', {}, 'Forecast daily load, next 30 days'),
      el('p', { class: 'muted' }, 'A new page costs several extra reviews in its first weeks. This is what the planner would schedule each day, with no daily cap, if every review passed.'),
      loadLines(p.forecast, p.budget_pages, [
        { key: 'current', label: 'Current schedule', color: 'var(--series-1)' },
        { key: 'with_new', label: 'With this material', color: 'var(--series-2)' },
      ]),
      el('h2', {}, 'Selection'),
      el('div', { class: 'thumbs' }, p.pages.map(pg => pageView(pg, {
        label: `p. ${pg.page}`,
        focus: new Set(pg.ayahs.filter(a => a.selected).map(a => a.id)),
        classes: a => a.selected ? [a.in_schedule ? 'sched' : 'sel'] : [],
      }))),
    );
  }

  fill(root, 
    el('h1', {}, 'Add new material'),
    el('p', { class: 'lede' }, 'Add ayahs after you have revised or relearned them properly, usually a page at a time. You recite the selection once from memory and grade it; that grade is each ayah’s first review.'),
    el('div', { class: 'seg', role: 'group', 'aria-label': 'Choose by' }, modeBtns),
    el('div', { style: 'margin-top:12px' }, [pageRow, rangeRow]),
    out,
  );
  if (st.page || params.get('start')) preview();
}
