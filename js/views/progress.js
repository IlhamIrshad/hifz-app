// Progress: every mushaf page coloured by the average retrievability of its scheduled ayahs.
import { api, fill, el, fmtPages } from '../util.js';

// Diverging around the desired retention: red below (overdue), grey at target, blue above (safe).
const RED = ['#a82325', '#dc3c3d', '#f08a8a', '#f9c9c9'];
const BLUE = ['#b6d5f8', '#6aabf1', '#2370cd', '#0f4a96'];

function bins(rt) {
  return [
    { max: rt - 0.15, color: RED[0], label: `below ${(rt - 0.15).toFixed(2)}` },
    { max: rt - 0.08, color: RED[1], label: `${(rt - 0.15).toFixed(2)}–${(rt - 0.08).toFixed(2)}` },
    { max: rt - 0.03, color: RED[2], label: `${(rt - 0.08).toFixed(2)}–${(rt - 0.03).toFixed(2)}` },
    { max: rt, color: RED[3], label: `${(rt - 0.03).toFixed(2)}–${rt.toFixed(2)}` },
    { max: rt + 0.02, color: 'var(--mid)', label: `${rt.toFixed(2)}–${(rt + 0.02).toFixed(2)} (at target)` },
    { max: rt + 0.04, color: BLUE[0], label: `${(rt + 0.02).toFixed(2)}–${(rt + 0.04).toFixed(2)}` },
    { max: rt + 0.06, color: BLUE[1], label: `${(rt + 0.04).toFixed(2)}–${(rt + 0.06).toFixed(2)}` },
    { max: rt + 0.08, color: BLUE[2], label: `${(rt + 0.06).toFixed(2)}–${(rt + 0.08).toFixed(2)}` },
    { max: Infinity, color: BLUE[3], label: `above ${(rt + 0.08).toFixed(2)}` },
  ];
}

const tile = (label, value) => el('div', { class: 'tile' }, [el('div', { class: 'label' }, label), el('div', { class: 'value' }, value)]);

export async function render(root) {
  const p = await api('/api/progress');
  const B = bins(p.desired_retention);
  const colour = r => B.find(b => r < b.max).color;
  const juz = p.juz_start_pages;
  const rows = juz.map((start, j) => {
    const end = j + 1 < juz.length ? juz[j + 1] - 1 : 611;
    const cells = p.pages.filter(pg => pg.page >= start && pg.page <= end).map(pg => {
      const on = pg.r !== null;
      const tip = `p. ${pg.page}` + (on ? ` · strength ${pg.r.toFixed(2)} · ${Math.round(pg.share * 100)}% in schedule${pg.due ? ' · due' : ''}` : ' · not in schedule');
      return el('button', {
        class: `cell ${on ? 'on' : ''}`, title: tip, 'aria-label': tip,
        style: on ? `background:${colour(pg.r)}` : null,
        onclick: () => { location.hash = `#/add?page=${pg.page}`; },
      });
    });
    return el('div', { class: 'juz-row' }, [el('span', {}, `Juz ${j + 1}`), el('div', { class: 'cells' }, cells)]);
  });
  fill(root, 
    el('h1', {}, 'Progress'),
    el('p', { class: 'lede' }, 'Strength is the predicted chance of recalling an ayah today (FSRS retrievability), averaged by length over the page.'),
    el('div', { class: 'tiles' }, [
      tile('Pages in schedule', p.pages_in_schedule),
      tile('Ayahs in schedule', p.ayahs_in_schedule.toLocaleString()),
      tile('Average strength', p.mean_r === null ? '—' : p.mean_r.toFixed(2)),
      tile('Backlog', fmtPages(p.backlog_pages)),
      tile('Reviews, last 30 days', p.reviews_30d.toLocaleString()),
      tile('Pass rate, last 30 days', p.pass_rate_30d === null ? '—' : `${Math.round(p.pass_rate_30d * 100)}%`),
    ]),
    el('h2', {}, 'Mushaf'),
    el('div', { class: 'legend' }, [
      el('span', {}, [el('i', { class: 'sw' }), 'not in schedule']),
      ...B.map(b => el('span', {}, [el('i', { class: 'sw', style: `background:${b.color}` }), b.label])),
    ]),
    el('div', { class: 'mushaf-map' }, rows),
    el('p', { class: 'muted' }, 'Tap a page to add it (or see which of its ayahs are scheduled).'),
    el('h2', {}, 'Weakest surahs'),
    p.weakest_surahs.length ? el('div', { class: 'table-wrap' }, el('table', {}, [
      el('thead', {}, el('tr', {}, [el('th', {}, 'Surah'), el('th', { class: 'num' }, 'Strength'), el('th', { class: 'num' }, 'Pages scheduled'), el('th', { class: 'num' }, 'Ayahs scheduled'), el('th', { class: 'num' }, 'Due now')])),
      el('tbody', {}, p.weakest_surahs.map(s => el('tr', {}, [
        el('td', {}, `${s.surah}. ${s.name}`), el('td', { class: 'num' }, s.r.toFixed(3)), el('td', { class: 'num' }, s.pages),
        el('td', { class: 'num' }, `${s.ayahs} of ${s.of}`), el('td', { class: 'num' }, s.due_ayahs)]))),
    ])) : el('p', { class: 'muted' }, 'Nothing in the schedule yet.'),
  );
}
