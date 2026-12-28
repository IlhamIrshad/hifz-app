// The weekly test, the look back at last week, and a run of days to aim for.
import { WHEN } from '../../core/checks.js';
import { plural } from '../../core/streak.js';
import { cueView } from '../mushaf.js';
import * as store from '../store.js';
import { star } from '../star.js';
import { api, el, fill, fmtDate, toast } from '../util.js';

const crop = c => el('div', { class: 'crop' }, cueView({ kind: 'ayah', ayah: c.ayah, page: c.page }));
const back = (href, t) => el('a', { href }, `‹ ${t}`), oops = e => toast(e.message, 'error'), long = d => fmtDate(d, { day: 'numeric', month: 'long' });

export const test = { async render(root) {
  const t = await api('/api/test'), all = t.questions, missed = new Set(); let at = 0;
  const top = n => [el('p', { class: 'crumbs' }, [back('#/progress', 'Progress'), el('span', { class: 'muted' }, n)]), el('div', { class: 'through-bar', 'aria-hidden': 'true' }, all.map((_, i) => el('i', { class: i < at ? 'on' : '' })))];
  if (!all.length) { fill(root, el('div', { class: 'home' }, [el('p', { class: 'crumbs' }, back('#/progress', 'Progress')), el('h1', {}, 'Test yourself'), el('p', { class: 'lede' }, `There isn’t enough to ask about yet. It needs a few surahs of more than ${t.ahead} ayahs that you didn’t recite today.`)])); return; }
  function start() {
    fill(root, el('div', { class: 'home' }, [el('p', { class: 'crumbs' }, back('#/progress', 'Progress')), el('h1', {}, 'Test yourself'),
      el('p', { class: 'lede' }, `${plural(all.length, 'random place')} in what you know. You see one ayah, and carry on from memory for the next ${t.ahead}.`),
      el('ul', { class: 'tips' }, [el('li', {}, 'An ayah you miss comes back tomorrow.'), el('li', {}, 'One you get right changes nothing, so there is no harm in a hard question.'), el('li', {}, 'You aren’t told the surah until you have answered.')]),
      t.last ? el('p', { class: 'muted' }, `Last time, on ${long(t.last.date)}: ${t.last.clean} of ${t.last.asked} without a slip.`) : null,
      el('button', { class: 'btn primary big', onclick: ask }, 'Start')]));
  }
  function ask() {
    const q = all[at]; if (!q) { finish(); return; }
    const answer = el('div'), show = el('button', { class: 'btn primary big', onclick: () => {
      const wrong = new Set();
      const next = el('button', { class: 'btn primary big', onclick: () => { for (const id of wrong) missed.add(id); at++; ask(); scrollTo(0, 0); } });
      const say = () => { next.textContent = wrong.size ? `${plural(wrong.size, 'slip')}, next` : 'No slips, next'; };
      fill(answer, el('h2', {}, `${q.answer[0].ayah.name} ${q.answer[0].ayah.surah}:${q.answer[0].ayah.ayah} to ${q.answer.at(-1).ayah.ayah}`), el('p', { class: 'muted' }, 'Tap any that went wrong.'),
        el('div', { class: 'verses' }, q.answer.map(c => { const b = el('button', { class: 'verse slip', 'aria-pressed': false, onclick: () => { const id = c.ayah.id; if (wrong.has(id)) wrong.delete(id); else wrong.add(id); b.setAttribute('aria-pressed', String(wrong.has(id))); say(); } }, [el('span', { class: 'verse-top' }, [el('b', {}, `${c.ayah.surah}:${c.ayah.ayah}`), el('small', {}, 'went wrong')]), crop(c)]); return b; })), next);
      say(); show.remove();
    } }, 'Show the answer');
    fill(root, el('div', { class: 'home' }, [...top(`Question ${at + 1} of ${all.length}`), el('h1', { class: 'ask' }, `Carry on from here for ${t.ahead} ayahs`), el('div', { class: 'cue-box' }, cueView({ kind: 'ayah', ayah: q.cue.ayah, page: q.cue.page })), show, answer]));
  }
  async function finish() {
    try {
      const r = await api('/api/test', { method: 'POST', body: { asked: all.map(q => q.id), missed: [...missed] } }), refs = all.flatMap(q => q.answer).filter(c => missed.has(c.ayah.id)).map(c => `${c.ayah.surah}:${c.ayah.ayah}`);
      fill(root, el('div', { class: 'home' }, [...top('Done'), el('section', { class: 'next' }, [el('h2', {}, `${r.clean} of ${r.asked} without a slip`), el('p', {}, refs.length ? `${refs.join(', ')} ${refs.length === 1 ? 'comes' : 'come'} back tomorrow.` : 'Every place held up.'), el('a', { class: 'btn primary big', href: '#/today' }, 'Back to Today')])]));
    } catch (e) { oops(e); }
  }
  start();
} };

// ------------------------------------------------------------------ last week
const SEEN = 'week-seen';
export const weekSeen = async from => await store.get(SEEN) === from;
const dates = w => `${fmtDate(w.from, { day: 'numeric', month: 'short' })} to ${fmtDate(w.to, { day: 'numeric', month: 'short' })}`;
const numbers = w => [[w.pages, w.pages === 1 ? 'page recited' : 'pages recited'], [w.surahs, w.surahs === 1 ? 'surah in full' : 'surahs in full'], [w.found, w.found === 1 ? 'slip found' : 'slips found'], [w.repaired, w.repaired === 1 ? 'slip put right' : 'slips put right']];

// A picture of the week to send to someone: numbers only.
function picture(w) {
  const c = document.createElement('canvas'), W = c.width = 1080, H = c.height = 1080, g = c.getContext('2d'), font = (size, weight = 400) => { g.font = `${weight} ${size}px system-ui, -apple-system, "Segoe UI", sans-serif`; };
  g.fillStyle = '#1d5fa8'; g.fillRect(0, 0, W, H); g.textAlign = 'center';
  g.save(); g.translate(W / 2, 300); g.scale(4.1, 4.1); g.fillStyle = '#fff'; g.beginPath(); for (let i = 0; i < 16; i++) { const r = i % 2 ? 35.2 : 46, a = i * Math.PI / 8; g.lineTo(r * Math.cos(a), r * Math.sin(a)); } g.fill(); g.restore();
  g.fillStyle = '#1d5fa8'; font(170, 800); g.fillText(w.days, W / 2, 360);
  g.fillStyle = '#fff'; font(62, 700); g.fillText(`${w.days === 1 ? 'day' : 'days'} of revision`, W / 2, 590); g.fillStyle = '#c9dcf2'; font(38); g.fillText(dates(w), W / 2, 650);
  numbers(w).forEach(([n, t], i) => { const x = i % 2 ? 790 : 290, y = 790 + Math.floor(i / 2) * 150; g.fillStyle = '#fff'; font(72, 800); g.fillText(n, x, y); g.fillStyle = '#c9dcf2'; font(34); g.fillText(t, x, y + 46); });
  return new Promise(ok => c.toBlob(ok, 'image/png'));
}
export const week = { async render(root) {
  const w = await api('/api/week'), done = async () => { if (w) await store.set(SEEN, w.from); location.hash = '#/today'; };
  if (!w) { fill(root, el('div', { class: 'home' }, [el('p', { class: 'crumbs' }, back('#/today', 'Today')), el('h1', {}, 'Your week'), el('p', { class: 'lede' }, 'There was no revision last week. This page fills up on Mondays.')])); return; }
  const file = picture(w).then(b => new File([b], 'my week.png', { type: 'image/png' }));  // made ahead: iPhones want sharing straight from the tap
  let image = null; file.then(f => { image = f; }, () => {});
  const share = el('button', { class: 'btn primary big', onclick: async () => {
    const f = image || await file;
    try {
      if (navigator.canShare?.({ files: [f] })) await navigator.share({ files: [f] });
      else { const u = URL.createObjectURL(f); el('a', { href: u, download: f.name }).click(); setTimeout(() => URL.revokeObjectURL(u), 60000); }
    } catch (e) { if (e.name !== 'AbortError') oops(e); }
  } }, 'Share my week');
  const pick = when => { fill(moment, el('div', { class: 'choices', role: 'group', 'aria-label': 'When you will revise' }, Object.entries(WHEN).map(([k, t]) => el('button', { 'aria-pressed': k === when, onclick: async () => { const v = k === when ? null : k; try { await api('/api/config', { method: 'PUT', body: { revise_when: v } }); pick(v); } catch (e) { oops(e); } } }, t[0].toUpperCase() + t.slice(1)))), el('p', { class: 'muted small-note' }, when ? `Your first reminder will start with “${WHEN[when][0].toUpperCase()}${WHEN[when].slice(1)}”. The time of the reminder stays as it is in Settings.` : 'Choosing a moment that already happens every day makes it easier to keep.')); }, moment = el('div');
  pick(w.when);
  fill(root, el('div', { class: 'home' }, [el('p', { class: 'crumbs' }, back('#/today', 'Today')), el('p', { class: 'muted small-note' }, `Last week, ${dates(w)}`), el('h1', {}, w.days === 7 ? 'You revised every day' : `You revised on ${plural(w.days, 'day')}`),
    el('div', { class: 'nums' }, numbers(w).map(([n, t]) => el('div', {}, [el('b', {}, n), el('span', {}, t)]))), w.test ? el('p', { class: 'muted' }, `Test on ${long(w.test.date)}: ${w.test.clean} of ${w.test.asked} without a slip.`) : null,
    el('h2', {}, 'When will you revise this week?'), moment,
    el('h2', {}, 'Send it to someone'), el('p', { class: 'muted' }, 'A picture with these numbers and nothing else: no ayahs and no marks.'), share, el('button', { class: 'big', onclick: done }, 'Done')]));
} };

// ------------------------------------------------------------------ a run to aim for
export const run = { async render(root) {
  const r = await api('/api/run'), aim = async goal => { try { await api('/api/config', { method: 'PUT', body: { run_goal: goal } }); toast(goal ? `Aiming for ${goal} days` : 'No aim set'); run.render(root); } catch (e) { oops(e); } };
  const note = o => (o.days === 7 && r.days < 7 ? 'Earns a rest day' : o.days === 66 ? 'About when a habit starts to run by itself, in studies' : '');
  fill(root, el('div', { class: 'home run' }, [el('p', { class: 'crumbs' }, back('#/today', 'Today')), star('on', r.days),
    el('h1', {}, r.reached ? `You reached ${r.goal} days` : r.goal ? `${r.left} to go to ${r.goal} days` : `${plural(r.days, 'day')} so far`),
    el('p', { class: 'lede' }, r.reached ? 'What will you aim for next?' : r.goal ? 'You can change your aim at any time.' : 'What will you aim for?'),
    el('div', { class: 'aims' }, r.options.map(o => el('button', { 'aria-pressed': o.days === r.goal, onclick: () => aim(o.days) }, [el('b', {}, `${o.days} days`), el('span', {}, [`${o.left} to go`, note(o)].filter(Boolean).join('. '))]))),
    r.goal ? el('button', { class: 'big', onclick: () => aim(null) }, 'No aim') : null,
    el('p', { class: 'muted small-note' }, 'One submitted passage keeps a day. Missing one now and then does little harm, which is what rest days are for.')]));
} };
