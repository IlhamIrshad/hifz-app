// The eight-pointed star that marks the quarters in the mushaf, used here for days.
import { el, svg } from './util.js';

const POINTS = Array.from({ length: 16 }, (_, i) => { const r = i % 2 ? 35.2 : 46, a = i * Math.PI / 8; return `${(r * Math.cos(a)).toFixed(1)} ${(r * Math.sin(a)).toFixed(1)}`; });
const PATH = `M${POINTS.join('L')}Z`;

export function star(kind, number = null) {
  const s = svg('svg', { viewBox: '-50 -50 100 100', class: `star ${kind}`, 'aria-hidden': 'true' }, [svg('path', { d: PATH })]);
  if (number !== null) { const t = svg('text', { y: 13.5, 'text-anchor': 'middle', style: `font-size:${number > 999 ? 26 : number > 99 ? 32 : 39}px` }); t.textContent = number; s.append(t); }
  return s;
}

const WORDS = { done: 'revised', rest: 'rest day', break: 'on a break', free: 'nothing was due', missed: 'missed', today: 'not yet', before: '', ahead: '' };
const LOOK = { done: 'on', rest: 'held', break: 'held', free: 'held' };
// Monday to Sunday, this week.
export const weekRow = week => el('ol', { class: 'week' }, week.map(d => {
  const name = o => new Date(`${d.date}T12:00:00`).toLocaleDateString('en-GB', { weekday: o });
  return el('li', { class: d.today ? 'now' : '', 'aria-label': [name('long'), WORDS[d.state]].filter(Boolean).join(': ') }, [star(LOOK[d.state] || 'off'), name('short')]);
}));
export const inARow = n => (n === 1 ? '1 day so far' : `${n} days in a row`);
