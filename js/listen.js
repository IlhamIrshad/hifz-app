// The recording controls: a box to record in while reciting from memory, and a player to check it against the page.
import { el, fill, toast } from './dom.js';
import { bring, canRecord, erase, load, record, soundFor } from './recorder.js';

const HEADPHONES = /airpods|buds|beats|bluetooth|headset|hands.?free|headphone/i;  // their microphones sound muffled while they also play
const BACK_SECONDS = 5, SPEEDS = [1, 1.25, 1.5, 2], NOTHING_HEARD_AFTER = 2;
const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// Leaving the screen stops the microphone (keeping what was recorded) and any playback.
let active = null;
export async function hush() { const a = active; active = null; await a?.(); }
globalThis.addEventListener?.('hashchange', hush);

// onChange(state) is told 'none', 'recording' or 'saved'. finish() stops a running recording and waits until it is saved.
// `more`: something to show under the button before recording starts.
export async function recordBox(pid, span, onChange, more = null) {
  const box = el('section', { class: 'record', 'aria-label': 'Record your recitation' });
  let running = null, timer = 0, lock = null;
  if (!canRecord()) { onChange('none'); return { box: null, finish: async () => {}, seconds: () => null }; }

  const stayAwake = async () => { try { lock = await navigator.wakeLock?.request('screen'); } catch { /* the screen may dim */ } };
  const onVisible = () => { if (running && document.visibilityState === 'visible') stayAwake(); };

  // A file recorded in another app. It has to be one that this browser can play.
  const file = el('input', { type: 'file', accept: 'audio/*', hidden: true, 'aria-hidden': 'true', tabindex: '-1' });
  file.addEventListener('change', async () => {
    const f = file.files[0]; if (!f) return;
    const url = URL.createObjectURL(f), probe = new Audio();
    try {
      const seconds = await new Promise((ok, no) => { probe.onloadedmetadata = () => ok(probe.duration); probe.onerror = () => no(new Error('This file can’t be played here. Try another one, or record in Hifz.')); probe.src = url; });
      await bring(pid, span, f, Number.isFinite(seconds) ? seconds : 0); toast('Recording added');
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
      el('p', { class: 'muted' }, 'Play it back against the page to catch slips you didn’t notice. It stays on this device and is deleted when you submit.'),
      other(), more,
    ].flat());
    onChange(saved ? 'saved' : 'none');
  }

  async function start(e) {
    e.currentTarget.disabled = true; e.currentTarget.textContent = 'Starting the microphone…';
    const trouble = el('p', { class: 'notice block', hidden: true, role: 'alert' });
    const say = m => { trouble.textContent = m; trouble.hidden = !m; };
    try {
      running = await record(pid, span, { onTrouble: say, wanted: () => box.isConnected, onEnd: why => { settle(); if (why) toast(why, 'error'); } });
    } catch (err) { toast(err.message, 'error'); await idle(); return; }
    if (!running) return;  // left the screen before it started
    const time = el('b', { class: 'time' }, '0:00'), bar = el('i'), quiet = el('p', { class: 'muted', hidden: true }, 'No sound picked up yet. Check that the microphone isn’t covered.');
    timer = setInterval(() => {
      if (!running) return;
      time.textContent = clock(running.seconds());
      bar.style.transform = `scaleX(${Math.min(1, Math.sqrt(running.level() ?? 0) * 1.4)})`;
      quiet.hidden = !(running.heard() === false && running.seconds() > NOTHING_HEARD_AFTER);
    }, 100);
    fill(box, el('div', { class: 'row' }, [
      el('i', { class: 'rec-dot on', 'aria-hidden': 'true' }), el('span', {}, 'Recording'), time,
      el('span', { class: 'level', 'aria-hidden': 'true' }, bar),
      el('button', { class: 'small', onclick: async () => { await running?.stop(); await erase(pid); await idle(); } }, 'Discard'),
    ]), quiet, HEADPHONES.test(running.mic) ? el('p', { class: 'muted' }, `Recording through ${running.mic}. Headphone microphones often sound muffled, so take them off if you can.`) : null, trouble);
    active = finish;
    document.addEventListener('visibilitychange', onVisible);
    stayAwake();
    onChange('recording');
  }

  function settle() {
    running = null; clearInterval(timer);
    document.removeEventListener('visibilitychange', onVisible);
    lock?.release?.().catch(() => {}); lock = null;
    if (box.isConnected) idle();
  }
  async function finish() { await running?.stop(); }

  await idle();
  return { box, finish, seconds: () => running?.seconds() ?? null };
}

// The player for a saved recording, or null when there is none.
export async function player(pid, span) {
  const saved = canRecord() ? await load(pid, span).catch(() => null) : null;
  if (!saved) return null;
  const url = URL.createObjectURL(saved.sound), audio = el('audio', { src: url, preload: 'auto' });
  let speed = SPEEDS.indexOf(+localStorage.playbackSpeed), dragging = false, measuring = false;
  if (speed < 0) speed = 0;
  const total = () => (Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : saved.seconds);
  const out = { played: false, silent: saved.silent, filtered: saved.filtered };

  async function begin() {
    if (measuring) { measuring = false; audio.currentTime = 0; }
    soundFor('playback');
    audio.playbackRate = SPEEDS[speed];
    out.played = true;
    try { await audio.play(); } catch (e) { toast(`This recording won’t play: ${e.message}`, 'error'); }
  }
  const play = el('button', { class: 'primary', onclick: () => (audio.paused ? begin() : audio.pause()) }, 'Play');
  out.playAt = seconds => { const going = begin(); audio.currentTime = Math.max(0, seconds); show(); return going; };
  const back = el('button', { 'aria-label': `Back ${BACK_SECONDS} seconds`, onclick: () => { audio.currentTime = Math.max(0, audio.currentTime - BACK_SECONDS); show(); } }, `−${BACK_SECONDS} s`);
  const rate = el('button', { onclick: () => { speed = (speed + 1) % SPEEDS.length; localStorage.playbackSpeed = SPEEDS[speed]; audio.playbackRate = SPEEDS[speed]; show(); } });
  const place = el('input', { type: 'range', min: 0, max: 1000, value: 0, step: 1, 'aria-label': 'Place in the recording' });
  place.addEventListener('input', () => { dragging = true; time.textContent = clock(place.value / 1000 * total()); });
  place.addEventListener('change', () => { dragging = false; audio.currentTime = place.value / 1000 * total(); show(); });
  const time = el('span', { class: 'time' });

  function show() {
    play.textContent = audio.paused ? 'Play' : 'Pause';
    rate.textContent = `${SPEEDS[speed]}×`;
    rate.setAttribute('aria-label', `Speed ${SPEEDS[speed]} times`);
    if (dragging || measuring) return;
    place.value = Math.round(1000 * Math.min(1, audio.currentTime / total()));
    place.setAttribute('aria-valuetext', `${clock(audio.currentTime)} of ${clock(total())}`);
    time.textContent = `${clock(audio.currentTime)} / ${clock(total())}`;
  }
  for (const e of ['play', 'pause', 'ended', 'timeupdate', 'durationchange', 'seeked']) audio.addEventListener(e, show);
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
  show();

  active = () => { audio.pause(); audio.removeAttribute('src'); audio.load(); URL.revokeObjectURL(url); };
  out.bar = el('section', { class: 'player', 'aria-label': 'Your recording' }, [back, play, place, time, rate, audio]);
  return out;
}
