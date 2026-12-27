// A goal with a date: whether you are on track, worked out from your own history, and what would get you there.
import { api, el, fill, fmtDate, toast } from '../util.js';
import { goalNow } from '../goalbox.js';
import { plural } from '../../core/streak.js';

export const TAG = { on: 'On track', tight: 'Tight', off: 'Not on track yet', done: 'Done' };
const day = iso => fmtDate(iso, { day: 'numeric', month: 'long', ...(Math.abs(Date.parse(iso) - Date.now()) > 330 * 864e5 ? { year: 'numeric' } : {}) });  // the year only when it could be mistaken
export const stateOf = g => (g.start >= 1 ? 'done' : g.state);
export const short = g => { const s = stateOf(g); return s === 'done' ? 'Done' : s === 'off' ? TAG.off : `${TAG[s]}, ${plural(g.spare, 'day')} to spare`; };
const pace = (b, p) => `${b} pages a day, ${p === 1 ? 'one new piece' : p === 2 ? 'two new pieces' : `${p} new pieces`}`;

export async function render(root) {
  const g = await api('/api/goal');
  if (!g.goal) return form(root, g);
  const box = el('div', { class: 'home' }); fill(root, box);
  const save = async (body, words) => { try { await api('/api/goal', { method: 'PUT', body }); toast(words); render(root); } catch (e) { toast(e.message, 'error'); } };
  const head = () => [el('p', { class: 'crumbs' }, el('a', { href: '#/progress' }, '‹ Progress')), el('p', { class: 'muted small-note' }, 'Goal'), el('h1', {}, `${g.name} by ${day(g.goal.by)}`)];
  const foot = () => el('div', { class: 'actions' }, [el('button', { onclick: () => form(root, g) }, 'Change the goal'), el('button', { onclick: () => { if (confirm('Remove this goal? Your schedule and Up next stay as they are.')) save({ off: true }, 'Goal removed'); } }, 'Remove it')]);
  const draw = (r, working) => {
    if (!r) { fill(box, ...head(), el('p', { class: 'muted' }, [el('span', { class: 'spinner' }), ' Playing your schedule forward. This takes a few seconds.']), foot()); return; }
    const s = stateOf(r), done = Math.round(100 * r.start), then = Math.round(100 * (r.at_by ?? 1));
    const words = s === 'done' ? 'Every ayah of it is in your schedule. Keep revising to hold on to it.'
      : s === 'off' ? `At ${pace(r.budget, r.pieces)}, you’d have ${then}% of it by then${r.finish ? `, and all of it about ${day(r.finish)}` : ''}.`
        : `At ${pace(r.budget, r.pieces)}, you’d finish about ${day(r.finish)}. That leaves ${plural(r.spare, 'day')} to spare.`;
    const use = { pace: w => async () => { try { await api('/api/config', { method: 'PUT', body: { daily_budget_pages: w.budget, new_pieces_per_day: w.pieces } }); toast(`Set to ${w.budget} pages a day`); render(root); } catch (e) { toast(e.message, 'error'); } }, date: w => () => save({ juz: r.goal.juz, by: w.by }, 'Date changed'), less: w => () => save({ juz: w.juz, by: r.goal.by }, 'Goal changed') }, NAME = { pace: w => pace(w.budget, w.pieces), date: w => `Keep this pace, aim for ${day(w.by)}`, less: w => `Keep this pace, aim for ${w.name.replace('Juz', 'juz')}`, daily: () => 'Revise every day at this pace' };
    const way = w => el('li', { class: 'way' }, [el('span', {}, [el('b', {}, NAME[w.kind](w)), el('small', {}, w.finish ? `Done about ${day(w.finish)}${w.kind !== 'date' && w.spare > 0 ? `, ${plural(w.spare, 'day')} to spare` : ''}` : '')]), use[w.kind] ? el('button', { onclick: use[w.kind](w) }, 'Use') : null]);
    fill(box, ...head(), el('p', {}, el('span', { class: `state ${s}` }, TAG[s])), el('p', { class: 'goal-words' }, words),
      r.moved && s !== 'done' ? el('p', { class: 'muted small-note' }, `That’s ${plural(Math.abs(r.moved), 'day')} ${r.moved > 0 ? 'later' : 'sooner'} than on ${day(r.since)}.`) : null,
      el('div', { class: 'goal-bar', role: 'img', 'aria-label': `${done}% added now, ${then}% expected by the date` }, [el('i', { class: 'then', style: `width:${then}%` }), el('i', { class: 'now', style: `width:${done}%` })]),
      el('div', { class: 'through-words' }, [el('span', {}, `${done}% added now`), s === 'done' ? null : el('span', {}, `${then}% expected by ${day(r.goal.by)}`)]),
      r.steps?.length && s !== 'done' ? el('section', {}, [el('h2', {}, 'On the way'), el('ul', { class: 'later plain' }, r.steps.map(x => el('li', {}, [el('b', {}, `Juz ${x.juz}`), el('span', {}, x.done ? 'in your schedule' : x.at ? `about ${day(x.at)}` : 'after the date')])))]) : null,
      r.ways.length ? el('section', {}, [el('h2', {}, s === 'tight' ? 'For more room' : 'Ways to make it'), el('ul', { class: 'ways' }, r.ways.map(way))]) : null,
      s === 'done' ? null : el('p', { class: 'muted small-note' }, `Worked out from your own strengths, your pages a day and Up next${r.regular < 0.99 ? `, and that you revise about ${Math.round(r.regular * 7)} days in 7, as you have lately` : ', if you revise every day'}. It changes as you go: a missed day moves the date.`),
      working ? el('p', { class: 'muted small-note' }, [el('span', { class: 'spinner' }), ' Working it out again…']) : null, foot());
  };
  draw(null);
  try { const r = await goalNow(x => draw(x, true)); if (box.isConnected) draw(r); } catch (e) { fill(box, ...head(), el('p', { class: 'notice block' }, e.message), foot()); }
}

function form(root, g) {
  const juz = Array.from({ length: 30 }, (_, i) => 30 - i), pick = (label, v) => el('select', { 'aria-label': label }, juz.map(j => el('option', { value: j, selected: j === v }, `Juz ${j}`)));
  const from = pick('From juz', g.goal ? Math.max(...g.goal.juz) : g.from), to = pick('to juz', g.goal ? Math.min(...g.goal.juz) : g.to), by = el('input', { type: 'date', min: g.tomorrow, value: g.goal?.by || g.ramadan || '' });
  const quick = [['Ramadan', g.ramadan], ['In a month', g.month], ['In three months', g.quarter]].filter(([, d]) => d);
  const save = el('button', { class: 'btn primary big', onclick: async () => {
    const a = +from.value, b = +to.value, list = juz.filter(j => j <= Math.max(a, b) && j >= Math.min(a, b));
    if (!by.value || by.value < g.tomorrow) { toast('Choose a date after today', 'error'); return; }
    save.disabled = true;
    try { await api('/api/goal', { method: 'PUT', body: { juz: list, by: by.value, line_up: true } }); toast('Goal set, and lined up in Up next'); render(root); } catch (e) { toast(e.message, 'error'); save.disabled = false; }
  } }, 'Set the goal');
  fill(root, el('div', { class: 'home' }, [el('p', { class: 'crumbs' }, el('a', { href: '#/progress' }, '‹ Progress')), el('h1', {}, g.goal ? 'Change the goal' : 'Set a goal'),
    el('p', { class: 'lede' }, 'Choose what to have in your schedule and by when. Hifz works out from your own history whether that will happen, and what would help.'),
    el('div', { class: 'form-grid' }, [el('label', { class: 'field' }, [el('span', {}, 'What'), el('div', { class: 'picker-row' }, [from, el('span', {}, 'to'), to])]), el('label', { class: 'field' }, [el('span', {}, 'By'), by])]),
    el('div', { class: 'actions' }, quick.map(([t, d]) => el('button', { class: 'small', onclick: () => { by.value = d; } }, `${t}: ${day(d)}`))),
    el('p', { class: 'muted small-note' }, `${g.ramadan ? 'The start of Ramadan is calculated, so it can be a day out. ' : ''}Setting a goal also puts it in Up next.`), save,
    g.goal ? el('button', { class: 'big', onclick: () => render(root) }, 'Cancel') : null]));
}

// One line about the goal, for Today and Progress. It fills itself in when the answer is ready.
export function goalLine({ offer = false } = {}) {
  const box = el('div', { class: 'goal-line' });
  api('/api/goal').then(async g => {
    if (!g.goal) { if (offer) fill(box, el('ul', { class: 'later' }, el('li', {}, el('a', { href: '#/goal' }, [el('b', {}, 'Set a goal with a date'), el('span', {}, '›')])))); return; }
    const draw = r => { const s = r && stateOf(r); fill(box, el('a', { class: 'goal-link', href: '#/goal' }, [el('span', {}, `${g.name} by ${day(g.goal.by)}`), el('span', { class: `state ${s || ''}` }, r ? short(r) : 'Working it out…')])); };
    draw(null); draw(await goalNow(draw));
  }).catch(e => { console.warn('goal', e); fill(box); });
  return box;
}
