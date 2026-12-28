// A sound check: the same few ayahs recorded with the phone's voice filter off and on, to hear which is clearer. Web
// apps can't turn the filter off completely on iPhones, and can't choose Voice Isolation either: only its owner can.
import { chooseFilter, filterChosen, filterOn, load, record, canRecord } from '../recorder.js';
import { hush } from '../listen.js';
import { isApple } from '../device.js';
import { el, fill, toast } from '../util.js';

const LONGEST = 60;  // seconds
const clock = s => `0:${String(Math.floor(s)).padStart(2, '0')}`;

export async function render(root) {
  await hush();
  const crumbs = el('p', { class: 'crumbs' }, el('a', { href: '#/settings' }, '‹ Settings'));
  if (!canRecord()) { fill(root, crumbs, el('h1', {}, 'Sound check'), el('p', { class: 'lede' }, 'This browser can’t record.')); return; }
  let running = null, audio = null; const cards = [], quiet = () => { audio?.pause(); audio = null; };
  const card = (on, title, about) => {
    const pid = `sound-${on ? 'on' : 'off'}`, box = el('section', { class: 'take' }), bar = el('i'), time = el('b', { class: 'time' }, '0:00');
    async function draw() {
      const have = await load(pid, 'check').catch(() => null), mine = running?.pid === pid;
      if (mine) { fill(box, el('h2', {}, title), el('div', { class: 'row' }, [el('i', { class: 'rec-dot on', 'aria-hidden': 'true' }), time, el('span', { class: 'level', 'aria-hidden': 'true' }, bar), el('button', { class: 'primary', onclick: () => running?.stop() }, 'Stop')]), about); return; }
      const used = filterChosen() && filterOn() === on;
      const play = el('button', { onclick: async () => {
        if (audio?.card === pid && !audio.paused) { audio.pause(); return; }
        quiet(); const url = URL.createObjectURL(have.sound); audio = new Audio(url); audio.card = pid; audio.onplay = () => { play.textContent = 'Pause'; }; audio.onpause = audio.onended = () => { play.textContent = '▶ Play'; };
        try { await audio.play(); } catch (e) { toast(`This won’t play: ${e.message}`, 'error'); }
      } }, '▶ Play');
      fill(box, el('h2', {}, [title, used ? el('span', { class: 'tag-used' }, 'in use') : null]), about,
        el('div', { class: 'actions' }, [el('button', { disabled: !!running, onclick: go }, have ? 'Record again' : 'Record'), have ? play : null, have && !used ? el('button', { class: 'primary', onclick: () => { chooseFilter(on); toast('Kept for your next recordings'); cards.forEach(c => c.draw()); } }, 'This one is clearer') : null]));
    }
    async function go(e) {
      quiet(); e.currentTarget.disabled = true;
      try {
        const r = await record(pid, 'check', { filter: on, wanted: () => box.isConnected, onEnd: why => { clearInterval(running?.timer); running = null; if (why) toast(why, 'error'); cards.forEach(c => c.draw()); } });
        if (!r) return;
        running = { pid, stop: r.stop, timer: setInterval(() => { if (!box.isConnected) { r.stop(); return; } time.textContent = clock(r.seconds()); bar.style.transform = `scaleX(${Math.min(1, Math.sqrt(r.level() ?? 0) * 1.4)})`; if (r.seconds() >= LONGEST) r.stop(); }, 100) };
      } catch (err) { toast(err.message, 'error'); }
      cards.forEach(c => c.draw());
    }
    const c = { box, draw }; cards.push(c); return c;
  };
  const off = card(false, 'Filter off', el('p', { class: 'muted' }, filterChosen() ? 'The sound with as little filtering as Hifz can ask for.' : 'How Hifz has recorded until now.'));
  const on = card(true, 'Filter on', el('p', { class: 'muted' }, 'Your phone’s own voice filter, as in a call. Voice Isolation goes with this one.'));
  fill(root, el('div', { class: 'home sound' }, [crumbs, el('h1', {}, 'Sound check'),
    el('p', { class: 'lede' }, 'Recite the same few ayahs with each setting, for about 15 seconds, the way you usually do. Then play both and keep the clearer one.'),
    off.box, on.box,
    isApple ? el('section', {}, [el('h2', {}, 'To record only your voice'), el('p', {}, 'Voice Isolation belongs to the iPhone, so you turn it on yourself, once:'),
      el('ol', { class: 'steps' }, [el('li', {}, ['Tap ', el('b', {}, 'Record'), ' under Filter on, and leave it recording.']), el('li', {}, 'Swipe down from the top right corner of the screen to open Control Centre.'), el('li', {}, ['Tap the controls for Hifz or Safari at the top, then choose ', el('b', {}, 'Voice Isolation'), ' under Mic Mode.']), el('li', {}, 'Go back to Hifz and recite.')]),
      el('p', { class: 'muted' }, 'If your voice still cuts out, try Wide Spectrum there instead: it leaves everything in, noise too. If there is no Mic Mode, your iPhone doesn’t offer it to web apps.')]) : null,
    el('section', {}, [el('h2', {}, 'If neither is clear'), el('p', {}, 'Record in the Voice Memos app instead, save the memo to Files, and choose “Use a recording from another app” in the passage. Voice Memos can use Voice Isolation too, from iOS 26. You can still peek in Hifz while it records.')]),
    el('p', { class: 'muted small-note' }, 'These two recordings stay on this phone, and go when you open Today.')]));
  cards.forEach(c => c.draw());
}
