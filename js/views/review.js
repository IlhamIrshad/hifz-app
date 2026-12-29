// Review: cue -> recite -> reveal the mushaf pages and mark errors (self, then optional partner) -> submit.
import { afterSubmit, api, fill, el, follow, labelOf, META, openBig, peek, pickJump, placesBox, soundCheck, stopsEarly, toast } from '../util.js';
import { hush, player, recordBox } from '../listen.js';
import { filterChosen, startsByItself } from '../recorder.js';
import { cueView, pageView } from '../mushaf.js';
import { erase } from '../recorder.js';

const KNOWS_THE_WAY = 5;  // passages after which the explanations are left out
const HOLD_MS = 450;      // holding an ayah plays from there
const ORDER = ['good', 'hard', 'again'];
const LABEL = { good: 'Good', hard: 'Hard', again: 'Again' };
const ERRORS = [
  ['', 'Type of error…'],
  ['stuck', 'Got stuck, needed a prompt'],
  ['skipped', 'Skipped words or ayahs'],
  ['jump', 'Jumped to a similar verse'],
];
const SHORT = { stuck: 'Got stuck', skipped: 'Skipped', jump: 'Jumped' };
const RANK = { again: 1, hard: 2, good: 3 };
const NAME = { 1: 'again', 2: 'hard', 3: 'good' };

function validRef(s) {
  const m = /^\s*(\d{1,3})\s*:\s*(\d{1,3})\s*$/.exec(s || '');
  if (!m) return false;
  const surah = META.surahs[+m[1] - 1];
  return !!surah && +m[2] >= 1 && +m[2] <= surah.ayahs;
}

let goOn = null;  // a passage to carry on checking after it was drawn again

export async function render(root, pid) {
  const at = location.hash;
  await hush();
  const d = await api(`/api/passages/${pid}`);
  const span = `${d.start.surah}:${d.start.ayah}-${d.end.surah}:${d.end.ayah}`;
  const st = {
    stage: d.status === 'submitted' ? 'result' : d.status === 'dropped' ? 'dropped'
      : (Object.values(d.draft.self || {}).some(m => !m.peek) || Object.keys(d.draft.partner || {}).length || d.draft.partner_done) ? 'grade' : 'recite',  // ayahs marked on the way, by peeking, don't end the reciting
    attempt: 'self',
    marks: { self: { ...(d.draft.self || {}) }, partner: { ...(d.draft.partner || {}) } },
    partnerDone: !!d.draft.partner_done,
    upto: d.draft.upto || null,  // the last ayah recited, when they stopped early
  };
  const brief = d.practised >= KNOWS_THE_WAY;
  if (goOn === pid) st.stage = 'grade';
  goOn = null;
  const token = root.dataset.review = String(Math.random());
  const title = `${labelOf(d.start)} → ${d.end.surah}:${d.end.ayah}`;
  const gradable = new Set(d.gradable);
  const inPassage = new Set(d.pages.flatMap(p => p.ayahs.filter(a => a.in_passage).map(a => a.id)));
  const groups = new Map();

  // Marks are saved to the server per attempt, and other devices' marks are picked up while grading.
  const waiting = { self: 0, partner: 0 };
  const saveMarks = Object.fromEntries(['self', 'partner'].map(a => [a, () => {
    if (st.correcting) return;
    clearTimeout(waiting[a]);
    waiting[a] = setTimeout(() => save(a), 400);
  }]));
  let savedEl;
  async function save(attempt, extra = {}) {
    if (st.correcting) return;
    clearTimeout(waiting[attempt]);
    try {
      await api(`/api/passages/${pid}/draft`, { method: 'PUT', body: { attempt, marks: st.marks[attempt], ...extra } });
      if (savedEl) savedEl.textContent = 'Marks saved; you can finish grading later.';
      waiting[attempt] = 0;
    } catch (e) { waiting[attempt] = 0; toast(e.message, 'error'); throw e; }
  }
  const quietly = p => p?.catch(() => {});
  let live = null;
  const nameOf = id => { const a = d.pages.flatMap(p => p.ayahs).find(x => x.id === id); return a ? `${a.surah}:${a.ayah}` : live?.name(id) ?? ''; };
  const counts = id => gradable.has(id) && id <= (st.upto || d.end.id);  // graded this time
  // How far they got, when that isn't the end of the passage. Going further needs more pages, so the screen is drawn again.
  async function goTo(id) { await save('self', { upto: id }); goOn = pid; await render(root, pid); }

  const here = () => location.hash === at && root.dataset.review === token;
  async function pickUpOtherDevices() {
    if (!here() || st.stage !== 'grade' || st.correcting) return;
    try {
      const { status, draft } = await api(`/api/passages/${pid}/draft`);
      if (!here() || st.stage !== 'grade') return;
      if (status !== 'open') { render(root, pid); return; }
      let changed = false;
      for (const a of ['self', 'partner']) {
        if (waiting[a] || JSON.stringify(draft[a]) === JSON.stringify(st.marks[a])) continue;
        st.marks[a] = { ...draft[a] };
        changed = true;
      }
      if (!waiting.partner && draft.partner_done !== st.partnerDone) { st.partnerDone = draft.partner_done; changed = true; }
      if (changed) {
        refreshOverlay();
        if (!panelEl.contains(document.activeElement) || !document.activeElement.matches('input, select')) panel();
      }
    } catch { /* offline for a moment: try again on the next tick */ }
    setTimeout(pickUpOtherDevices, 2500);
  }

  // ------------------------------------------------------------ stages
  async function recite() {
    const isAdd = d.kind === 'add';
    const check = el('button', { class: 'primary', onclick: async () => { check.disabled = true; const was = rec.seconds() != null; await rec.finish(); const past = was && live ? live.past() : undefined; live?.leave(); if (past !== undefined && past !== (d.recited?.id ?? null)) { await goTo(past); return; } st.stage = 'grade'; draw(); } });
    live = await follow?.({ pid, span, from: d.start, to: d.limit, end: d.end, kind: d.kind }).catch(e => { console.warn('listener', e); return null; }) ?? null;
    if (live) addEventListener('hashchange', () => live.leave(), { once: true });
    let state0 = null;
    const rec = await recordBox(pid, span, state => {
      state0 ??= state;
      check.textContent = { none: 'I have recited: check against the mushaf', recording: 'Stop and check against the mushaf', saved: 'Check against the mushaf' }[state];
    }, { live, brief, more: soundCheck && !(brief && filterChosen()) && el('p', { class: 'muted' }, [filterChosen() ? 'Sound not clear? ' : 'Does your voice cut out or sound muffled when you play it back? ', el('a', { href: soundCheck }, 'Do a sound check')]) });
    if (!here()) return;
    // stuck without anyone to prompt: look at one ayah, and mark it, without stopping the recording
    const looked = el('div', { class: 'looked', 'aria-live': 'polite' }), shown = new Set(), byPeek = () => Object.entries(st.marks.self).filter(([, m]) => m.peek).map(([id]) => +id);
    const tell = () => fill(looked, byPeek().map(id => el('p', {}, [`${nameOf(id)} is marked Again. `, el('button', { class: 'small', onclick: () => { delete st.marks.self[id]; saveMarks.self(); tell(); } }, 'Undo')])));
    const look = peek && el('button', { onclick: () => peek({ pages: d.pages, gradable, limit: d.limit?.id, shown, last: Math.max(...shown, ...byPeek(), 0) || null, seconds: rec.seconds?.(), where: rec.seconds?.() != null ? live?.where() : null, recording: () => rec.seconds?.() != null, mark: (id, jump = null) => { st.marks.self[id] = { grade: 'again', error: jump ? 'jump' : 'stuck', jump, peek: true }; saveMarks.self(); tell(); } }) }, 'I’m stuck: peek');
    tell();
    fill(root, 
      el('h1', {}, isAdd ? 'Recite the new material' : 'Recite'),
      brief ? null : el('p', { class: 'lede' }, isAdd
        ? 'Recite the selection once from memory, then check it against the mushaf. That grade is each ayah’s first review.'
        : 'Recite from memory alone first. That self-attempt is what measures retention, before any revision.'),
      el('div', { class: 'cue-box' }, [
        el('small', { class: 'muted' }, 'Cue: the ayah before your passage (not graded)'),
        cueView(d.cue),
        d.cue.kind === 'ayah' ? el('div', { class: 'muted' }, `${labelOf(d.cue.ayah)} · page ${d.cue.ayah.page}`) : null,
      ]),
      el('p', { class: 'stop' }, [
        d.cue.kind === 'surah' ? `From the start of ${d.cue.name}, recite until ` : 'From the next ayah, recite until ',
        el('b', {}, d.stop.text), d.stop.where ? ` (${d.stop.where})` : '',
        el('br'), el('span', { class: 'muted' }, `about ${d.stop.length} · ${d.n_ayahs} ayahs, starting at ${d.start.surah}:${d.start.ayah} on page ${d.start.page}`),
      ]),
      rec.box, looked,
      el('div', { class: 'actions' }, [check, look, el('a', { class: 'btn', href: '#/today' }, 'Back to Today')]),
    );
    if (startsByItself() && state0 === 'none' && !byPeek().length) rec.begin();
  }

  function classesFor(a, view) {
    if (!a.in_passage) return [];
    const cls = ['passage'];
    if (view === 'result') {
      const r = d.result?.[a.id];
      if (r) cls.push(NAME[r.rating]); else cls.push('locked');
      return cls;
    }
    if (!gradable.has(a.id)) return [...cls, 'locked'];
    if (!counts(a.id)) return [...cls, 'later'];
    if (a.id === st.playing) cls.push('playing');
    const m = st.marks[st.attempt][a.id];
    if (m && m.grade !== 'good') cls.push(m.grade);
    return cls;
  }

  // One page with its marks. Every drawing of an ayah is kept, so a tap shows on the small page and in full screen.
  function sheet(page, view) {
    const pv = pageView(page, {
      focus: inPassage,
      label: `p. ${page.page}`,
      classes: a => classesFor(a, view),
      tappable: a => view === 'grade' && a.in_passage && gradable.has(a.id),
      onTap: view === 'grade' ? tap : null,
    });
    pv.querySelectorAll('.ay').forEach(g => { const id = +g.dataset.id; if (!groups.has(id)) groups.set(id, []); groups.get(id).push(g); });
    if (view === 'grade') holdToPlay(pv);
    return pv;
  }
  // Holding an ayah plays the recording from there; a tap still marks it.
  function holdToPlay(pv) {
    let timer = 0, from = null, held = false; const off = () => { clearTimeout(timer); timer = 0; };
    pv.addEventListener('pointerdown', e => { const g = e.target.closest?.('.ay.passage'); held = false; off(); if (!g || !st.player || !st.timeline?.length || st.choosing) return; from = [e.clientX, e.clientY]; timer = setTimeout(() => { held = true; playFrom(+g.dataset.id); }, HOLD_MS); });
    pv.addEventListener('pointermove', e => { if (timer && Math.hypot(e.clientX - from[0], e.clientY - from[1]) > 10) off(); });
    for (const k of ['pointerup', 'pointercancel', 'pointerleave']) pv.addEventListener(k, off);
    pv.addEventListener('click', e => { if (held) { held = false; e.stopPropagation(); e.preventDefault(); } }, true);
    pv.addEventListener('contextmenu', e => { if (st.timeline?.length) e.preventDefault(); });
  }
  function playFrom(id) {
    const hit = st.timeline.find(([, i]) => i === id);
    if (!hit) { toast(`I couldn’t hear where ${nameOf(id)} is in the recording`); return; }
    st.player.playAt(hit[0]);
  }
  // The ayah being played lights up. The page only moves by itself while it is playing and nobody is scrolling.
  let touched = 0; const byHand = () => { touched = Date.now(); };
  for (const k of ['touchmove', 'wheel']) addEventListener(k, byHand, { passive: true });
  addEventListener('hashchange', () => { for (const k of ['touchmove', 'wheel']) removeEventListener(k, byHand); }, { once: true });
  function followSound(t, paused) {
    if (!st.timeline?.length || st.stage !== 'grade') return;
    let id = null; for (const [at, i] of st.timeline) { if (at > t + 0.05) break; id = i; }
    if (id === st.playing) return;
    st.playing = id; refreshOverlay();
    const g = groups.get(id)?.at(-1);
    if (!g || paused || Date.now() - touched < 4000) return;
    if (big) { const k = d.pages.findIndex(p => p.ayahs.some(a => a.id === id)); if (k !== big.page()) big.go(k); return; }
    const r = g.getBoundingClientRect(), under = dockEl?.getBoundingClientRect().top ?? innerHeight;
    if (r.top < 70 || r.bottom > under - 20) scrollTo({ top: scrollY + r.top - innerHeight * 0.3, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }
  function pagesView(view) {
    groups.clear();
    return el('div', { class: 'pages' }, d.pages.map(page => sheet(page, view)));
  }

  // Full screen, where there is one: marking goes on there, with what the last tap did underneath.
  let big = null, lastTap = null;
  function goBig(view) {
    lastTap = null;
    big = openBig({ pages: d.pages, view: page => sheet(page, view), foot: view === 'grade' ? bigFoot : () => null, onClose: () => { big = null; for (const [id, list] of groups) groups.set(id, list.filter(g => g.isConnected)); if (view === 'grade') panel(); } });
  }
  function bigFoot(close) {
    const t = tallyOf(st.marks[st.attempt]), a = lastTap && d.pages.flatMap(p => p.ayahs).find(x => x.id === lastTap), m = a && st.marks[st.attempt][a.id];
    const why = m?.grade === 'again' ? el('div', { class: 'why' }, [el('span', {}, `${a.surah}:${a.ayah}`), ...ERRORS.slice(1).map(([v, l]) => el('button', { class: 'small', 'aria-pressed': m.error === v, onclick: () => { setError(a.id, m.error === v ? null : v); big?.refresh(); if (m.error === 'jump' && !m.jump) askJump(a); } }, v === 'jump' && m.jump ? `Jumped to ${m.jump}` : SHORT[v] || l))]) : null;
    return [why, el('div', { class: 'big-bar' }, [el('span', {}, [t.again ? `${t.again} Again` : '', t.hard ? `${t.hard} Hard` : ''].filter(Boolean).join(', ') || 'Tap an ayah: once for Hard, twice for Again'), el('button', { class: 'primary', onclick: close }, 'Done')])];
  }
  // Which verse was it? Likely ones are suggested, where the app can.
  async function askJump(a) {
    if (!pickJump) return;
    const m = st.marks[st.attempt][a.id];
    try { const r = await pickJump(`${a.surah}:${a.ayah}`, m.jump, wentTo(a.id) || wentTo(a.id + 1) || wentTo(a.id - 1)); if (r !== null && here()) { m.jump = r || null; saveMarks[st.attempt](); } } catch (e) { toast(e.message, 'error'); }
    if (big) big.refresh(); else if (here()) panel();
  }
  const verseName = ref => `${META.surahs[+ref.split(':')[0] - 1].name} ${ref}`;
  // The verse the second listener heard them go to instead of this ayah, if any.
  const wentTo = id => st.jumps?.get(id) || null;
  function setError(id, error) { const m = st.marks[st.attempt][id]; m.error = error; m.jump = error === 'jump' ? m.jump || wentTo(id) : null; saveMarks[st.attempt](); }

  function refreshOverlay() {
    for (const [id, list] of groups) for (const g of list) {
      const a = { id, in_passage: inPassage.has(id) };
      const tap = a.in_passage && gradable.has(id) && counts(id);
      g.setAttribute('class', ['ay', tap ? 'tap' : '', ...classesFor(a, 'grade')].join(' '));
    }
  }

  function tap(id, g) {
    if (st.choosing) { stopAt(id); return; }
    if (!counts(id)) { toast(`You stopped at ${nameOf(st.upto)}, so ${nameOf(id)} stays for later`); return; }
    const marks = st.marks[st.attempt];
    const cur = marks[id]?.grade || 'good';
    const next = ORDER[(ORDER.indexOf(cur) + 1) % 3];
    if (next === 'good') delete marks[id];
    else { const jump = next === 'again' ? marks[id]?.jump || wentTo(id) : null; marks[id] = { grade: next, error: next === 'again' ? marks[id]?.error || (jump ? 'jump' : null) : null, jump }; }
    if (st.attempt === 'partner' && !st.partnerDone) { st.partnerDone = true; quietly(save('partner', { partner_done: true })); }
    else saveMarks[st.attempt]();
    refreshOverlay(); st.places?.refresh();
    g.classList.add('flash');
    setTimeout(() => g.classList.remove('flash'), 250);
    lastTap = id;
    if (big) big.refresh(); else panel();
  }

  // Stopped before the end: only what was recited is graded, and the rest stays open as a passage of its own.
  const earlyBtn = el('button', { onclick: () => { st.choosing = true; early(); } }, 'I stopped early'), earlyBox = el('div', { 'aria-live': 'polite' });
  function stopAt(id) {
    st.choosing = false; st.upto = id && id !== d.end.id ? id : null;
    quietly(save('self', { upto: st.upto })); refreshOverlay(); early(); panel(); st.places?.refresh();
  }
  function early() {
    const short = st.upto && st.upto < d.end.id, next = short && nameOf(st.upto + 1), end = `${d.end.surah}:${d.end.ayah}`, more = d.recited && d.recited.id - d.end.id, extra = st.upto > d.end.id ? st.upto - d.end.id : 0;
    earlyBtn.hidden = !stopsEarly || !!st.correcting || !!st.upto || !!st.choosing || gradable.size < 2;
    fill(earlyBox, st.choosing ? el('p', { class: 'notice' }, ['Tap the last ayah you recited. ', el('button', { class: 'small', onclick: () => { st.choosing = false; early(); } }, 'Cancel')])
      : extra ? el('p', { class: 'notice ok' }, [`You recited ${extra} more ayah${extra === 1 ? '' : 's'}, to ${nameOf(st.upto)}. ${extra === 1 ? 'It’s' : 'They’re'} graded too. `, el('button', { class: 'small', onclick: () => stopAt(null) }, extra === 1 ? 'Leave it out' : 'Leave them out')])
      : more && !st.upto ? el('p', { class: 'notice' }, [`The ${more === 1 ? 'ayah' : `${more} ayahs`} after ${end} ${more === 1 ? 'isn’t' : 'aren’t'} graded. `, el('button', { class: 'small', onclick: () => stopAt(d.recited.id) }, more === 1 ? 'Grade it too' : 'Grade them too')])
      : st.upto ? el('p', { class: 'notice' }, [`You stopped at ${nameOf(st.upto)}. ${next === end ? next : `${next} to ${end}`} ${next === end ? 'stays' : 'stay'} for later. `, el('button', { class: 'small', onclick: () => stopAt(null) }, 'I finished it')]) : null);
  }

  let panelEl, dockEl, submitBtn; const tallyEl = el('span', { class: 'dock-tally' });
  function grade() {
    if (Object.values(st.marks.self).some(m => m.peek)) { for (const m of Object.values(st.marks.self)) delete m.peek; saveMarks.self(); }
    panelEl = el('aside', { class: 'panel sticky' }); dockEl = el('section', { class: 'dock' }); st.playing = null;
    submitBtn = el('button', { class: 'primary submit', onclick: submit }); fill(dockEl, el('div', { class: 'dock-row' }, [tallyEl, submitBtn]));
    fill(root, 
      el('p', { class: 'crumbs' }, el('a', { href: '#/today' }, '‹ Today')),
      el('h1', {}, title),
      st.correcting ? el('p', { class: 'notice' }, 'Correcting a submitted passage. The original grades stay in your history.') : null,
      brief ? null : el('p', { class: 'lede' }, 'Tap an ayah to cycle Good → Hard → Again. Anything you don’t tap stays Good, so a clean passage is one tap on Submit.'),
      el('div', { class: 'actions' }, [openBig ? el('button', { onclick: () => goBig('grade') }, 'Full screen') : null, earlyBtn]),
      earlyBox,
      el('div', { class: 'review-grid' }, [pagesView('grade'), panelEl]),
      dockEl,
    );
    panel(); early();
    if (st.correcting) return;
    setTimeout(pickUpOtherDevices, 2500);
    player(pid, span, { title: `${labelOf(d.start)} to ${d.end.surah}:${d.end.ayah}`, onTime: followSound }).then(async p => {
      if (!p || !here() || st.stage !== 'grade') return;
      st.player = p; p.side.append(submitBtn); fill(dockEl, p.bar); panel();
      // where there is a second listener: the places it suggests hearing again. Marking there is the same as tapping the page.
      const mark = (id, grade, { jump = null, error = null } = {}) => { if (grade === 'good') delete st.marks.self[id]; else st.marks.self[id] = { grade, error: jump ? 'jump' : error, jump }; saveMarks.self(); refreshOverlay(); panel(); };
      const places = await placesBox?.({ pid, span, from: d.start, to: d.limit || d.end, end: d.end }, { gradable, gradeOf: id => st.marks.self[id]?.grade || 'good', mark, play: t => p.playAt(t), filtered: p.filtered,
        heard: (r, jumps) => {
          st.jumps = jumps; let filled = false;  // ayahs already marked Again get the verse they were left for, once
          if (!r.told) for (const [id, ref] of jumps || []) { const m = st.marks.self[id]; if (m?.grade === 'again' && !m.jump && (!m.error || m.error === 'jump')) { m.error = 'jump'; m.jump = ref; filled = true; } }
          if (filled) { saveMarks.self(); panel(); }
          st.timeline = r.timeline || []; p.mark(r.places.map(x => x.at + 4)); early(); }, stopAt: st.upto ? null : stopAt, goTo: id => goTo(id).catch(e => toast(e.message, 'error')), recited: d.recited?.id || d.end.id });
      if (places && here() && st.stage === 'grade') { st.places = places; root.querySelector('.review-grid').before(places.box); }
    });
  }

  function tallyOf(marks) {
    const t = { good: 0, hard: 0, again: 0 };
    for (const id of gradable) if (counts(id)) t[marks[id]?.grade || 'good']++;
    return t;
  }

  function finalTally() {
    const t = { good: 0, hard: 0, again: 0 };
    for (const id of gradable) {
      if (!counts(id)) continue;
      const s = RANK[st.marks.self[id]?.grade || 'good'];
      const p = st.partnerDone ? RANK[st.marks.partner[id]?.grade || 'good'] : 3;
      t[NAME[Math.min(s, p)]]++;
    }
    return t;
  }

  function markItem(id, m) {
    const a = d.pages.flatMap(p => p.ayahs).find(x => x.id === id);
    const marks = st.marks[st.attempt];
    const li = el('li', {}, [
      el('div', { class: 'row' }, [
        el('span', {}, `${a.surah}:${a.ayah}`),
        el('span', { class: `tag ${m.grade}` }, LABEL[m.grade]),
        el('button', { class: 'small', onclick: () => { delete marks[id]; saveMarks[st.attempt](); refreshOverlay(); st.places?.refresh(); panel(); } }, 'Clear'),
      ]),
    ]);
    if (m.grade === 'again') {
      const sel = el('select', { 'aria-label': `Error type for ${a.surah}:${a.ayah}` },
        ERRORS.map(([v, l]) => el('option', { value: v, selected: (m.error || '') === v }, l)));
      sel.addEventListener('change', () => { setError(id, sel.value || null); panel(); if (m.error === 'jump' && !m.jump) askJump(a); });
      li.append(sel);
      if (m.error === 'jump' && pickJump) li.append(el('button', { onclick: () => askJump(a) }, m.jump ? `Jumped to ${verseName(m.jump)}` : 'Which verse did you jump to?'));
      else if (m.error === 'jump') {
        const inp = el('input', { placeholder: 'e.g. 7:117', value: m.jump || '', 'aria-label': 'Jumped to (surah:ayah, optional)' });
        const note = el('small', { class: 'muted' }, 'Jumped to (surah:ayah), optional');
        inp.addEventListener('input', () => {
          const v = inp.value.trim();
          m.jump = v || null;
          note.textContent = !v ? 'Jumped to (surah:ayah), optional' : validRef(v) ? `→ ${META.surahs[+v.split(':')[0] - 1].name} ${v}` : 'Write it as surah:ayah';
          saveMarks[st.attempt]();
        });
        li.append(el('div', { class: 'row' }, [inp, note]));
      }
    }
    return li;
  }

  function panel() {
    const marks = st.marks[st.attempt];
    const t = tallyOf(marks);
    const marked = [...gradable].filter(id => marks[id] && counts(id));
    const tabs = el('div', { class: 'tabs', role: 'tablist' }, [
      el('button', { class: 'tab', role: 'tab', 'aria-selected': st.attempt === 'self', onclick: () => { st.attempt = 'self'; refreshOverlay(); panel(); } }, 'Self-attempt'),
      d.partner_allowed ? el('button', { class: 'tab', role: 'tab', 'aria-selected': st.attempt === 'partner', onclick: () => { st.attempt = 'partner'; refreshOverlay(); panel(); } }, 'Partner') : null,
    ]);
    const intro = st.attempt === 'self'
      ? el('p', { class: 'muted' }, st.player
        ? `Play your recording and follow every word on the page. Tap an ayah when you hear a slip.${st.player.silent ? ' It may be silent, so play a few seconds first to check.' : ''}`
        : 'You recited from memory alone; now check against the page and mark what went wrong.')
      : el('div', {}, [
        el('p', { class: 'muted' }, 'After revising, recite to a listener, who marks errors here (or on their phone).'),
        (() => {
          const cb = el('input', { type: 'checkbox', checked: st.partnerDone });
          cb.addEventListener('change', () => { st.partnerDone = cb.checked; quietly(save('partner', { partner_done: cb.checked })); panel(); });
          return el('label', { class: 'switch' }, [cb, 'Partner recitation done']);
        })(),
      ]);
    const ft = finalTally();
    const hasJumpGap = Object.values(st.marks.self).concat(st.partnerDone ? Object.values(st.marks.partner) : [])
      .some(m => m.error === 'jump' && m.jump && !validRef(m.jump));
    savedEl = el('div', { class: 'saved' });
    st.gap = hasJumpGap;
    const sum = [ft.again ? `${ft.again} Again` : '', ft.hard ? `${ft.hard} Hard` : ''].filter(Boolean).join(', ') || 'all Good';
    tallyEl.textContent = sum; fill(submitBtn, el('b', {}, st.correcting ? 'Save' : 'Submit'), el('small', {}, st.upto && !st.correcting ? `to ${nameOf(st.upto)}` : sum));
    fill(panelEl, 
      tabs, intro,
      el('div', {}, [el('h3', {}, st.attempt === 'self' ? 'This attempt' : 'Partner attempt'),
        el('div', { class: 'tally' }, [
          el('div', {}, [el('b', {}, t.good), el('span', {}, 'Good')]),
          el('div', {}, [el('b', {}, t.hard), el('span', {}, 'Hard')]),
          el('div', {}, [el('b', {}, t.again), el('span', {}, 'Again')]),
        ])]),
      el('div', {}, [el('h3', {}, 'Marked'),
        marked.length ? el('ul', { class: 'marks' }, marked.map(id => markItem(id, marks[id]))) : el('p', { class: 'muted' }, 'Nothing marked.')]),
      d.notes?.length ? el('div', {}, [el('h3', {}, 'Your notes here'), el('ul', { class: 'marks' }, d.notes.map(n => el('li', {}, [el('b', {}, `${n.ref}${n.with ? ` and ${n.with}` : ''}`), n.text])))]) : null,
      el('details', {}, [el('summary', {}, 'How to grade'), el('ul', { class: 'help' }, [
        el('li', {}, [el('b', {}, 'Again: '), 'got stuck and needed a prompt; skipped words or ayahs; jumped to a similar verse.']),
        el('li', {}, [el('b', {}, 'Hard: '), 'noticeable hesitation; self-correction; a harakat or minor pronunciation slip.']),
        st.player ? el('li', {}, 'Not sure after replaying it? Mark it Hard.') : null,
        el('li', {}, 'Getting stuck at the start of an ayah counts on that ayah, not the one before.'),
        el('li', {}, 'The final grade is the worse of the two attempts.'),
      ])]),
      el('div', {}, [
        el('p', {}, [el('b', {}, 'Final: '), `${ft.good} Good, ${ft.hard} Hard, ${ft.again} Again`,
          (st.partnerDone || !d.partner_allowed) ? '' : el('span', { class: 'muted' }, ' (no partner attempt)')]),
        hasJumpGap ? el('p', { class: 'notice block' }, 'Fix the jump target (surah:ayah) or clear it before submitting.') : null,
        st.correcting ? el('button', { onclick: () => render(root, pid) }, 'Cancel') : null,
        savedEl,
      ]),
    );
  }

  async function submit() {
    if (st.gap) { toast('Say which verse you jumped to, or clear it, first', 'error'); panelEl.scrollIntoView({ block: 'end' }); return; }
    if (st.player && !st.player.played && !st.player.silent && !confirm('You haven’t played your recording yet. Submit anyway? Submitting deletes the recording.')) return;
    submitBtn.disabled = true;
    try {
      if (st.correcting) {
        const c = await api(`/api/passages/${pid}/correct`, { method: 'POST', body: { self: st.marks.self, partner: st.partnerDone ? st.marks.partner : null } });
        toast(c.changed ? `Corrected ${c.changed} ayah${c.changed === 1 ? '' : 's'}` : 'Nothing changed');
        render(root, pid);
        return;
      }
      // save anything still waiting, then submit what the server holds: it has the partner's marks too
      for (const a of ['self', 'partner']) if (waiting[a]) await save(a);
      const r = await api(`/api/passages/${pid}/submit`, { method: 'POST', body: stopsEarly ? { ...(st.upto ? { upto: st.upto } : {}), ...(st.player ? { recorded: st.player.seconds() } : {}) } : {} });
      await st.places?.submitted(st.marks.self);
      await erase(pid).catch(() => {});
      if (afterSubmit) { location.hash = afterSubmit(pid); return; }
      toast(`Submitted: ${r.tally.good} Good, ${r.tally.hard} Hard, ${r.tally.again} Again`);
      const today = await api('/api/today');
      const next = today.passages.find(p => p.status === 'open' && p.id !== pid);
      location.hash = next ? `#/review/${next.id}` : '#/today';
    } catch (err) { toast(err.message, 'error'); submitBtn.disabled = false; }
  }

  function result() {
    const t = { good: 0, hard: 0, again: 0 };
    for (const r of Object.values(d.result || {})) t[NAME[r.rating]]++;
    const lapses = Object.entries(d.result || {}).filter(([, r]) => r.rating < 3);
    fill(root, 
      el('h1', {}, title),
      el('p', { class: 'lede' }, `Submitted${d.corrected ? ' and corrected' : ''}: ${t.good} Good, ${t.hard} Hard, ${t.again} Again.`),
      lapses.length ? el('div', { class: 'table-wrap' }, el('table', {}, [
        el('thead', {}, el('tr', {}, ['Ayah', 'Final', 'Self', 'Partner', 'Error', 'Jumped to'].map(h => el('th', {}, h)))),
        el('tbody', {}, lapses.map(([id, r]) => {
          const a = d.pages.flatMap(p => p.ayahs).find(x => x.id === +id);
          return el('tr', {}, [`${a.surah}:${a.ayah}`, LABEL[NAME[r.rating]], LABEL[NAME[r.self]], r.partner ? LABEL[NAME[r.partner]] : '—', r.error || '—', r.jump || '—'].map(v => el('td', {}, v)));
        })),
      ])) : null,
      el('div', { class: 'actions' }, [
        el('a', { class: 'btn', href: '#/today' }, 'Back to Today'),
        el('button', { onclick: () => {
          Object.assign(st, { stage: 'grade', correcting: true, attempt: 'self', partnerDone: d.marks.partner_done,
            marks: { self: structuredClone(d.marks.self), partner: structuredClone(d.marks.partner) } });
          draw();
        } }, 'Correct grades'),
        el('button', { onclick: async () => {
          if (!confirm('Take back this submission? The passage opens again and its ayahs go back to how they were. The entries stay in your history, marked as undone.')) return;
          try { await api(`/api/passages/${pid}/undo`, { method: 'POST' }); toast('Submission undone'); render(root, pid); }
          catch (e) { toast(e.message, 'error'); }
        } }, 'Undo submission'),
      ]),
      pagesView('result'),
    );
  }

  function draw() {
    if (st.stage === 'recite') recite();
    else if (st.stage === 'grade') grade();
    else if (st.stage === 'result') result();
    else fill(root, el('h1', {}, title), el('p', { class: 'lede' }, 'This passage was dropped.'), el('a', { class: 'btn', href: '#/today' }, 'Back to Today'));
    window.scrollTo(0, 0);
  }
  draw();
}
