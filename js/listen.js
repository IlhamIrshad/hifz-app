// The recording controls: a box to record in while reciting from memory, and a player to check it against the page.
import { el, fill, svg, toast } from './dom.js';
import { bring, canRecord, erase, load, record, soundFor } from './recorder.js';

const HEADPHONES = /airpods|buds|beats|bluetooth|headset|hands.?free|headphone/i;  // their microphones sound muffled while they also play
const STEP = 5, SPEEDS = [1, 1.25, 1.5, 2], NOTHING_HEARD_AFTER = 2;
export const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export const usualSpeed = () => (SPEEDS.includes(+globalThis.localStorage?.playbackSpeed) ? +localStorage.playbackSpeed : 1);

// Leaving the screen stops the microphone (keeping what was recorded) and any playback.
let active = null;
export async function hush() { const a = active; active = null; await a?.(); }
globalThis.addEventListener?.('hashchange', hush);

// onChange(state) is told 'none', 'recording' or 'saved'. finish() stops a running recording and waits until it is saved.
//   live   follows along while recording, where there is a second listener (see follow() in the phone app)
//   brief  leaves out what someone knows after a few passages; more: something to show under the button before recording
export async function recordBox(pid, span, onChange, { more = null, live = null, brief = false } = {}) {
  const box = el('section', { class: 'record', 'aria-label': 'Record your recitation' });
  let running = null, timer = 0, lock = null;
  if (!canRecord()) { onChange('none'); return { box: null, finish: async () => {}, seconds: () => null, begin: async () => {} }; }

  const stayAwake = async () => { try { lock = await navigator.wakeLock?.request('screen'); } catch { /* the screen may dim */ } };
  const onVisible = () => { if (running && document.visibilityState === 'visible') stayAwake(); };

  // A file recorded in another app. It has to be one that this browser can play.
  const file = el('input', { type: 'file', accept: 'audio/*', hidden: true, 'aria-hidden': 'true', tabindex: '-1' });
  file.addEventListener('change', async () => {
    const f = file.files[0]; if (!f) return;
    const url = URL.createObjectURL(f), probe = new Audio();
    try {
      const seconds = await new Promise((ok, no) => { probe.onloadedmetadata = () => ok(probe.duration); probe.onerror = () => no(new Error('This file can’t be played here. Try another one, or record in Hifz.')); probe.src = url; });
      await bring(pid, span, f, Number.isFinite(seconds) ? seconds : 0); await live?.forget?.(); toast('Recording added');
    } catch (e) { toast(e.message, 'error'); } finally { URL.revokeObjectURL(url); file.value = ''; }
    await idle();
  });
  const other = () => [el('button', { class: 'small', onclick: () => file.click() }, 'Use a recording from another app'), file];

  async function idle() {
    const saved = await load(pid, span).catch(() => null);
    fill(box, saved ? [
      el('p', {}, [el('b', {}, `Recording saved, ${clock(saved.seconds)}.`), ' Check it against the mushaf, or record again to replace it.']),
      saved.silent ? el('p', { class: 'notice block' }, 'This recording may be silent. Play a few seconds on the next screen to check.') : null,
      el('button', { onclick: start }, 'Record again'), other(),
    ].flat() : [
      el('button', { onclick: start }, [el('i', { class: 'rec-dot', 'aria-hidden': 'true' }), 'Record my recitation']),
      brief ? null : el('p', { class: 'muted' }, 'Play it back against the page to catch slips you didn’t notice. It stays on this device and is deleted when you submit.'),
      other(), more,
    ].flat());
    onChange(saved ? 'saved' : 'none');
  }

  let starting = false;
  async function start(e) {
    if (running || starting) return;
    starting = true;
    if (e) { e.currentTarget.disabled = true; e.currentTarget.textContent = 'Starting the microphone…'; } else fill(box, el('p', { class: 'muted' }, 'Starting the microphone…'));
    const trouble = el('p', { class: 'notice block', hidden: true, role: 'alert' });
    const say = m => { trouble.textContent = m; trouble.hidden = !m; };
    try {
      running = await record(pid, span, { onTrouble: say, wanted: () => box.isConnected, onSound: live && live.hear, onEnd: why => { live?.end(); settle(); if (why) toast(why, 'error'); } });
    } catch (err) { toast(err.message, 'error'); await idle(); return; } finally { starting = false; }
    if (!running) return;  // left the screen before it started
    live?.begin();
    const time = el('b', { class: 'time' }, '0:00'), bar = el('i'), quiet = el('p', { class: 'muted', hidden: true }, 'No sound picked up yet. Check that the microphone isn’t covered.'), heard = el('p', { class: 'muted heard' }), arrived = el('div', { class: 'arrived', role: 'status', hidden: true });
    live?.onPlace(p => {
      heard.textContent = p.done ? `Hearing you at ${live.name(p.id)}` : `Hearing you at ${live.name(p.id)}${p.left === null || p.left > 3 ? '' : p.left ? `, ${p.left} ayah${p.left === 1 ? '' : 's'} to go` : ', the last one'}`;
      if (!p.done) return;
      box.classList.add('there'); arrived.hidden = false; const say = live.arrived(p); if (say.join() !== arrived.dataset.said) { arrived.dataset.said = say.join(); fill(arrived, el('b', {}, say[0]), el('p', {}, say[1])); }
    });
    timer = setInterval(() => {
      if (!running) return;
      time.textContent = clock(running.seconds());
      bar.style.transform = `scaleX(${Math.min(1, Math.sqrt(running.level() ?? 0) * 1.4)})`;
      quiet.hidden = !(running.heard() === false && running.seconds() > NOTHING_HEARD_AFTER);
    }, 100);
    fill(box, el('div', { class: 'row' }, [
      el('i', { class: 'rec-dot on', 'aria-hidden': 'true' }), el('span', {}, 'Recording'), time,
      el('span', { class: 'level', 'aria-hidden': 'true' }, bar),
      el('button', { class: 'small', onclick: async () => { live?.cancel(); await running?.stop(); await erase(pid); await idle(); } }, 'Discard'),
    ]), arrived, live ? heard : null, quiet, HEADPHONES.test(running.mic) ? el('p', { class: 'muted' }, `Recording through ${running.mic}. Headphone microphones often sound muffled, so take them off if you can.`) : null, trouble);
    active = finish;
    document.addEventListener('visibilitychange', onVisible);
    stayAwake();
    onChange('recording');
  }

  function settle() {
    box.classList.remove('there'); running = null; clearInterval(timer);
    document.removeEventListener('visibilitychange', onVisible);
    lock?.release?.().catch(() => {}); lock = null;
    if (box.isConnected) idle();
  }
  async function finish() { await running?.stop(); }

  await idle();
  return { box, finish, seconds: () => running?.seconds() ?? null, begin: () => start(null) };
}

// ------------------------------------------------------------------ the player
const icon = (d, text = '') => svg('svg', { viewBox: '0 0 32 32', 'aria-hidden': 'true', class: 'ic' }, [...d.map(([kind, path]) => svg('path', { d: path, class: kind })), text ? (() => { const t = svg('text', { x: 16, y: 20.6, 'text-anchor': 'middle' }); t.textContent = text; return t; })() : null].filter(Boolean));
const ICONS = {
  play: () => icon([['solid', 'M11 7.2v17.6c0 .9 1 1.4 1.7.9l12.6-8.8c.6-.4.6-1.3 0-1.8L12.7 6.3c-.7-.5-1.7 0-1.7.9z']]),
  pause: () => icon([['solid', 'M9.5 7h3.6c.6 0 1 .4 1 1v16c0 .6-.4 1-1 1H9.5c-.6 0-1-.4-1-1V8c0-.6.4-1 1-1zM18.9 7h3.6c.6 0 1 .4 1 1v16c0 .6-.4 1-1 1h-3.6c-.6 0-1-.4-1-1V8c0-.6.4-1 1-1z']]),
  back: () => icon([['line', 'M10.2 8.3A10.5 10.5 0 1 1 5.6 16'], ['solid', 'M12.6 3.2v9.4L5.2 8z']], String(STEP)),
  on: () => icon([['line', 'M21.8 8.3A10.5 10.5 0 1 0 26.4 16'], ['solid', 'M19.4 3.2v9.4L26.8 8z']], String(STEP)),
};

// A bar to drag or tap anywhere along. The whole row can be touched, not only the knob.
function scrubber({ at, total, seek }) {
  const fillBar = el('i'), knob = el('b'), ticks = el('span', { class: 'ticks' }), tip = el('span', { class: 'tip-time' });
  const bar = el('div', { class: 'scrub', role: 'slider', tabindex: '0', 'aria-label': 'Place in the recording', 'aria-valuemin': 0 }, [el('span', { class: 'track' }, [fillBar, ticks]), knob, tip]);
  let held = null;  // the place being dragged to, in seconds
  const draw = () => { const t = held ?? at(), n = total(), part = n ? Math.min(1, t / n) : 0; bar.style.setProperty('--at', part); bar.setAttribute('aria-valuemax', Math.round(n)); bar.setAttribute('aria-valuenow', Math.round(t)); bar.setAttribute('aria-valuetext', `${clock(t)} of ${clock(n)}`); };
  const under = e => { const r = bar.getBoundingClientRect(), pad = 10; return Math.min(1, Math.max(0, (e.clientX - r.left - pad) / (r.width - 2 * pad))) * total(); };
  const move = e => { if (held === null) return; held = under(e); tip.textContent = clock(held); draw(); bar.dispatchEvent(new CustomEvent('drag', { detail: held })); };
  bar.addEventListener('pointerdown', e => { if (e.button) return; e.preventDefault(); bar.setPointerCapture?.(e.pointerId); held = 0; bar.classList.add('held'); move(e); bar.focus({ preventScroll: true }); });
  bar.addEventListener('pointermove', move);
  const drop = keep => () => { if (held === null) return; const t = held; held = null; bar.classList.remove('held'); if (keep) seek(t); draw(); };
  bar.addEventListener('pointerup', drop(true)); bar.addEventListener('pointercancel', drop(false));
  bar.addEventListener('keydown', e => { const k = { ArrowLeft: -STEP, ArrowDown: -STEP, ArrowRight: STEP, ArrowUp: STEP }[e.key]; if (k) { e.preventDefault(); seek(at() + k); } else if (e.key === 'Home') seek(0); });
  return { bar, draw, held: () => held, mark: list => fill(ticks, list.map(t => el('i', { style: `left:${100 * Math.min(1, t / (total() || 1))}%` }))) };
}

// The player for a saved recording, or null when there is none. onTime(seconds) is told where it is while it plays.
export async function player(pid, span, { title = 'Your recitation', onTime = () => {} } = {}) {
  const saved = canRecord() ? await load(pid, span).catch(() => null) : null;
  if (!saved) return null;
  const url = URL.createObjectURL(saved.sound), audio = el('audio', { src: url, preload: 'auto' });
  let speed = SPEEDS.indexOf(usualSpeed()), measuring = false, frame = 0;
  const total = () => (Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : saved.seconds);
  const out = { played: false, silent: saved.silent, filtered: saved.filtered, seconds: () => total(), now: () => (measuring ? 0 : audio.currentTime) };

  async function begin() {
    if (measuring) { measuring = false; audio.currentTime = 0; }
    soundFor('playback');
    if (audio.currentTime >= total() - 0.2) audio.currentTime = 0;
    audio.playbackRate = SPEEDS[speed];
    out.played = true;
    try { await audio.play(); } catch (e) { toast(`This recording won’t play: ${e.message}`, 'error'); }
  }
  const seek = t => { if (measuring) measuring = false; audio.currentTime = Math.min(Math.max(0, t), Math.max(0, total() - 0.05)); show(); onTime(audio.currentTime); };
  out.playAt = seconds => { const going = begin(); seek(seconds); return going; };
  const line = scrubber({ at: () => out.now(), total, seek }), gone = el('span'), left = el('span');
  out.mark = line.mark;  // little ticks on the bar, for places worth hearing again
  const play = el('button', { class: 'round', onclick: () => (audio.paused ? begin() : audio.pause()) });
  const back = el('button', { class: 'plain', 'aria-label': `Back ${STEP} seconds`, onclick: () => seek(out.now() - STEP) }, ICONS.back());
  const on = el('button', { class: 'plain', 'aria-label': `Forward ${STEP} seconds`, onclick: () => seek(out.now() + STEP) }, ICONS.on());
  const rate = el('button', { class: 'plain rate', onclick: () => { speed = (speed + 1) % SPEEDS.length; localStorage.playbackSpeed = SPEEDS[speed]; audio.playbackRate = SPEEDS[speed]; show(); } });
  out.side = el('span', { class: 'side' });  // room at the end of the row for the screen's own button
  line.bar.addEventListener('drag', e => { gone.textContent = clock(e.detail); left.textContent = `-${clock(Math.max(0, total() - e.detail))}`; });

  let playing = null;
  function show() {
    if (playing !== !audio.paused) { playing = !audio.paused; fill(play, playing ? ICONS.pause() : ICONS.play()); play.setAttribute('aria-label', playing ? 'Pause' : 'Play'); }
    rate.textContent = `${SPEEDS[speed]}×`; rate.setAttribute('aria-label', `Speed ${SPEEDS[speed]} times`);
    line.draw();
    if (line.held() !== null) return;
    gone.textContent = clock(out.now()); left.textContent = `-${clock(Math.max(0, total() - out.now()))}`;
  }
  const glide = () => { cancelAnimationFrame(frame); if (audio.paused || !out.bar.isConnected) return; line.draw(); frame = requestAnimationFrame(glide); };  // smooth between the browser's own updates
  for (const e of ['play', 'pause', 'ended', 'timeupdate', 'durationchange', 'seeked']) audio.addEventListener(e, () => { show(); if (e === 'play') glide(); if (!measuring) onTime(audio.currentTime, audio.paused); });
  // Some browsers only learn how long a fresh recording is by going to its end once.
  audio.addEventListener('loadedmetadata', () => {
    audio.playbackRate = SPEEDS[speed];
    if (Number.isFinite(audio.duration) || !audio.paused) return;
    measuring = true;
    const done = () => { if (measuring) { measuring = false; audio.currentTime = 0; show(); } };
    audio.addEventListener('seeked', done, { once: true });
    setTimeout(done, 2000);
    audio.currentTime = 1e7;
  }, { once: true });
  const lockScreen = navigator.mediaSession;  // the phone's own controls, on the lock screen and headphones
  try {
    if (lockScreen && globalThis.MediaMetadata) {
      lockScreen.metadata = new MediaMetadata({ title, artist: 'Hifz' });
      for (const [k, f] of [['play', begin], ['pause', () => audio.pause()], ['seekbackward', () => seek(out.now() - STEP)], ['seekforward', () => seek(out.now() + STEP)]]) lockScreen.setActionHandler(k, f);
    }
  } catch { /* older browsers */ }

  active = () => { cancelAnimationFrame(frame); audio.pause(); audio.removeAttribute('src'); audio.load(); URL.revokeObjectURL(url); try { if (lockScreen) for (const k of ['play', 'pause', 'seekbackward', 'seekforward']) lockScreen.setActionHandler(k, null); } catch { /* nothing to undo */ } };
  out.bar = el('section', { class: 'player', 'aria-label': 'Your recording' }, [line.bar, el('div', { class: 'times' }, [gone, left]), el('div', { class: 'keys' }, [rate, back, play, on, out.side]), audio]);
  show();
  return out;
}
