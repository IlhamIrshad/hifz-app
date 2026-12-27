import { api, fill, el, fmtDate, fmtPages, labelOf, toast } from '../util.js';
import { loadColumns } from '../charts.js';
import { canRecord, tidy } from '../recorder.js';

const KIND = { review: 'Review', extra: 'Extra', add: 'New material' };

function cueLabel(c) {
  return c.kind === 'surah' ? `Start of ${c.name}` : labelOf(c.ayah);
}

export function passageCard(p, today, reload) {
  const done = p.status === 'submitted';
  const top = el('div', { class: 'card-top' }, [
    el('span', { class: `badge ${p.kind}` }, KIND[p.kind] || p.kind),
    p.date !== today ? el('span', { class: 'muted' }, `from ${fmtDate(p.date)}`) : null,
    el('span', { class: 'status' }, done ? 'Submitted' : 'Open'),
  ]);
  const route = el('div', { class: 'route' }, [
    el('div', {}, [el('small', {}, 'Cue'), el('b', {}, cueLabel(p.cue))]),
    el('span', { class: 'arrow', 'aria-hidden': 'true' }, '→'),
    el('div', {}, [el('small', {}, 'Recite from'), el('b', {}, `${p.start.surah}:${p.start.ayah}`), el('small', {}, `p. ${p.start.page}`)]),
    el('span', { class: 'arrow', 'aria-hidden': 'true' }, '→'),
    el('div', {}, [el('small', {}, 'until'), el('b', {}, p.stop.short), el('small', {}, p.stop.kind === 'page' ? p.stop.length : `p. ${p.end.page} · ${p.stop.length}`)]),
  ]);
  const meta = el('div', { class: 'muted' }, `${p.n_ayahs} ayahs · ${p.start.name}${p.end.name !== p.start.name ? ' – ' + p.end.name : ''} · ends at ${p.end.surah}:${p.end.ayah}`);
  const actions = el('div', { class: 'card-actions' });
  if (done) {
    const t = p.tally;
    actions.append(el('div', { class: 'tally-chips' }, [
      el('span', { class: 'chip' }, [el('i', { class: 'dot good' }), `${t.good} Good`]),
      t.hard ? el('span', { class: 'chip hard' }, [el('i', { class: 'dot hard' }), `${t.hard} Hard`]) : null,
      t.again ? el('span', { class: 'chip again' }, [el('i', { class: 'dot again' }), `${t.again} Again`]) : null,
    ]), el('a', { class: 'btn small', href: `#/review/${p.id}` }, 'View'));
  } else {
    actions.append(
      el('a', { class: 'btn primary', href: `#/review/${p.id}` }, 'Start'),
      el('button', {
        class: 'small', onclick: async () => {
          if (!confirm('Drop this passage? Its ayahs become available to plan again.')) return;
          try { await api(`/api/passages/${p.id}/drop`, { method: 'POST' }); reload(); } catch (e) { toast(e.message, 'error'); }
        },
      }, 'Drop'),
    );
  }
  return el('article', { class: `card ${done ? 'done' : ''}` }, [top, route, meta, actions]);
}

export function planActions(t, reload) {
  const remaining = t.budget_pages - t.planned_pages;
  const plan = async extra => {
    try {
      const r = await api('/api/plan', { method: 'POST', body: { extra } });
      toast(r.planned.length ? `Planned ${r.planned.length} more passage${r.planned.length > 1 ? 's' : ''}` : 'Nothing more worth reviewing today');
      reload();
    } catch (e) { toast(e.message, 'error'); }
  };
  return el('div', { class: 'actions' }, [
    el('button', { onclick: () => plan(false), disabled: remaining < 0.5 || !t.in_schedule }, 'Plan more'),
    el('button', { onclick: () => plan(true), disabled: !t.in_schedule }, 'Extra passage'),
    el('span', { class: 'muted' }, remaining >= 0.5 ? `${fmtPages(remaining)} of budget left` : 'Daily budget used'),
  ]);
}

export const forecastBlock = t => [
  el('h2', {}, 'Forecast daily load, next 30 days'),
  el('p', { class: 'muted' }, 'What the planner would schedule each day, with no daily cap, if every review passed. Includes ayahs pulled in early and the minimum-length filler around due ones.'),
  loadColumns(t.forecast, t.budget_pages),
];

export async function render(root) {
  const reload = () => render(root);
  const t = await api('/api/today');
  const open = t.passages.filter(p => p.status === 'open');
  if (canRecord()) tidy(open.map(p => p.id)).catch(() => {});
  fill(root, 
    el('h1', {}, 'Today'),
    el('p', { class: 'lede' }, [
      fmtDate(t.date, { weekday: 'long', day: 'numeric', month: 'long' }), ' · ',
      `${open.length} open passage${open.length === 1 ? '' : 's'} · ${fmtPages(t.planned_pages)} of your ${t.budget_pages}-page budget planned`,
      t.backlog_pages > 0 ? el('span', {}, [' · ', el('b', {}, `backlog ${fmtPages(t.backlog_pages)}`)]) : '',
    ]),
    t.passages.length ? el('div', { class: 'cards' }, t.passages.map(p => passageCard(p, t.date, reload)))
      : el('div', { class: 'empty' }, t.in_schedule
        ? 'Nothing is due today. Everything in your schedule is still strong; use Extra passage for extra revision.'
        : ['Your schedule is empty. ', el('a', { href: '#/add' }, 'Add a page'), ' you have revised properly to start.']),
    planActions(t, reload),
    ...forecastBlock(t),
  );
}
