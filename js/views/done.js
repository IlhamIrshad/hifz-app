// After a passage: the run ticks up on the first one of the day, then what this passage changed.
import { api, el, fill, toast } from '../util.js';
import { badge } from '../remind.js';
import { joinTouching } from '../join.js';
import { inARow, star, weekRow } from '../star.js';
import { minutesText } from '../../core/streak.js';

export async function render(root, pid) {
  await joinTouching();  // the rest of a passage stopped early may touch the next one
  const f = await api(`/api/passages/${encodeURIComponent(pid)}/finish`), s = f.streak, first = f.first_today;
  const big = star('on', first ? s.days - 1 : s.days), total = f.done + f.left;
  badge(f.left);
  const more = async () => {
    try {
      const { planned } = await api('/api/plan', { method: 'POST', body: { extra: true } });
      if (planned.length) location.hash = `#/review/${planned[0]}`; else { toast('Nothing more worth reviewing today'); location.hash = '#/today'; }
    } catch (e) { toast(e.message, 'error'); }
  };
  fill(root, el('div', { class: `finish ${first ? 'first' : ''}` }, el('div', { class: 'finish-in' }, [
    big, el('h1', {}, first ? inARow(s.days) : f.left ? `${f.done} of ${total} passages done` : 'Done for today'),
    first ? weekRow(s.week) : el('div', { class: 'through-bar', 'aria-hidden': 'true' }, Array.from({ length: Math.min(total, 16) }, (_, i) => el('i', { class: i < Math.round(f.done / total * Math.min(total, 16)) ? 'on' : '' }))),
    f.rest ? el('p', { class: 'rest-note' }, `The rest, from ${f.rest}, stays on Today.`) : null,
    el('ul', { class: 'finish-facts' }, f.facts.map(x => el('li', {}, [el('b', {}, x.title), x.note ? el('span', {}, x.note) : null]))),
    f.slips ? el('a', { class: 'btn big', href: `#/repair/${encodeURIComponent(pid)}` }, f.slips === 1 ? 'Put the slip right' : `Put ${f.slips} slips right`) : null,
    f.next ? el('a', { class: f.slips ? 'quiet' : 'btn big', href: `#/review/${f.next}` }, `Next passage, ${minutesText(f.next_lines, f.pace.seconds, 1, { brackets: false })}`) : el('a', { class: f.slips ? 'quiet' : 'btn big', href: '#/today' }, 'Finish'),
    f.next ? el('a', { class: 'quiet', href: '#/today' }, 'That’s enough for today') : el('button', { class: 'quiet', onclick: more }, 'One more passage'),
  ])));
  if (first) setTimeout(() => { big.querySelector('text').textContent = s.days; big.classList.add('tick'); }, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 650);
}
