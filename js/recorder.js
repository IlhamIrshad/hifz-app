// Records a recitation into this browser's own storage. Nothing here is part of the shared history, so nothing is
// synced or sent anywhere. The sound is saved every couple of seconds, so a phone call or a closed app loses little.
const SAVE_EVERY_MS = 2000, BITS_PER_SECOND = 128000, HEARD = 0.01, WAKE_UP_MS = 3000;
const TYPES = ['audio/mp4', 'audio/webm'];

export const canRecord = () => !!(globalThis.navigator?.mediaDevices?.getUserMedia && globalThis.MediaRecorder && globalThis.indexedDB);

// ------------------------------------------------------------------ storage: one row per couple of seconds of sound
const all = pid => IDBKeyRange.bound([pid], [pid, []]);
let opened;
const open = () => opened ??= new Promise((ok, no) => {
  const r = indexedDB.open('hifz-recordings', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('parts', { keyPath: ['pid', 'n'] });
  r.onsuccess = () => ok(r.result);
  r.onerror = () => { opened = null; no(r.error); };
});
async function run(mode, work) {
  const tx = (await open()).transaction('parts', mode), q = work(tx.objectStore('parts'));
  return new Promise((ok, no) => { tx.oncomplete = () => ok(q?.result); tx.onerror = tx.onabort = () => no(tx.error || new Error('could not save')); });
}
export const browserDisk = {
  put: part => run('readwrite', s => { s.put(part); }),
  parts: pid => run('readonly', s => s.getAll(all(pid))),
  remove: pid => run('readwrite', s => { s.delete(all(pid)); }),
  pids: async () => [...new Set((await run('readonly', s => s.getAllKeys())).map(k => k[0]))],
};

// `span` says which ayahs were recited, so a recording is never offered for a different passage.
export async function load(pid, span, disk = browserDisk) {
  const parts = await disk.parts(pid);
  if (!parts.length || parts[0].span !== span) return null;
  const last = parts[parts.length - 1];
  return { sound: new Blob(parts.map(p => p.data), { type: last.type }), seconds: last.ms / 1000, silent: last.heard === false, filtered: parts[0].filtered ?? null };
}
export const erase = (pid, disk = browserDisk) => disk.remove(pid);
// A recording made elsewhere, such as in Voice Memos, takes the place of one made here.
export async function bring(pid, span, file, seconds, disk = browserDisk) {
  const data = await file.arrayBuffer();
  await disk.remove(pid);
  await disk.put({ pid, n: 0, span, type: file.type || 'audio/mp4', ms: seconds * 1000, heard: null, data });
}
// Recordings of passages that are no longer open (submitted on another device, or dropped) are deleted.
export async function tidy(openPids, disk = browserDisk) {
  for (const pid of await disk.pids()) if (!openPids.includes(pid)) await disk.remove(pid);
}

// ------------------------------------------------------------------ recording
const WHY = {
  NotAllowedError: 'Hifz isn’t allowed to use the microphone. Tap Record again and choose Allow, or recite without recording.',
  NotFoundError: 'No microphone was found on this device.',
  NotReadableError: 'The microphone is busy. Close any other app that is using it, then try again.',
};
const CUT_OFF = 'The microphone was cut off, so the recording stopped. What you recited until then is saved.';
// The device's own voice filter, as in a call: on or off, whichever sounded better in the sound check. iPhones only offer
// Voice Isolation for a microphone that has it on. Kept on this device.
export const filterOn = () => globalThis.localStorage?.micFilter === 'on';
export const chooseFilter = on => { localStorage.micFilter = on ? 'on' : 'off'; };
// Start recording as soon as a passage is opened, for those who always record.
export const startsByItself = () => globalThis.localStorage?.startRecording === 'yes';
export const chooseStart = on => { localStorage.startRecording = on ? 'yes' : 'no'; };
export const filterChosen = () => !!globalThis.localStorage?.micFilter;
// iPhones pick the speaker and allow the microphone according to this.
export function soundFor(use) { try { if (navigator.audioSession) navigator.audioSession.type = use; } catch { /* older browsers */ } }

// Call this straight from a tap. onTrouble gets a message, or '' once the trouble is over. If wanted() turns false while
// the browser is still asking for permission or the microphone is waking up, it is let go again and the answer is null.
export async function record(pid, span, { onTrouble = () => {}, onEnd = () => {}, wanted = () => true, disk = browserDisk, now = () => performance.now(), filter = filterOn(), onSound = null } = {}) {
  const level = listenIn();  // has to be created during the tap
  soundFor('play-and-record');
  let stream, recorder;
  const letGo = () => { stream?.getTracks().forEach(t => t.stop()); level.close(); };
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: filter, noiseSuppression: filter, autoGainControl: true } });
    if (!wanted()) { letGo(); soundFor('auto'); return null; }
    const type = TYPES.find(t => MediaRecorder.isTypeSupported(t));
    recorder = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: BITS_PER_SECOND });
  } catch (e) {
    letGo(); soundFor('auto');
    throw new Error(WHY[e.name] || `Recording didn’t start: ${e.message}`);
  }
  level.attach(stream, onSound);
  await level.awake(wanted);  // a microphone can take a second or two to wake up; don't say "Recording" before it has
  if (!wanted()) { letGo(); soundFor('auto'); return null; }
  await disk.remove(pid);

  const track = stream.getAudioTracks()[0], filtered = track.getSettings?.().echoCancellation ?? null;
  const began = now();
  let n = 0, saving = Promise.resolve(), lost = null, finish, asked = false, ended = false, why = CUT_OFF;
  const finished = new Promise(ok => { finish = ok; });
  recorder.ondataavailable = e => {
    if (!e.data?.size) return;
    const part = { pid, n: n++, span, type: recorder.mimeType || e.data.type, ms: now() - began, heard: level.heard(), filtered };
    saving = saving.then(async () => { if (!lost) await disk.put({ ...part, data: await e.data.arrayBuffer() }); })
      .catch(() => { lost ??= 'This device’s storage is full, so the rest isn’t being recorded.'; onTrouble(lost); });
  };
  track.onmute = () => onTrouble('The microphone was interrupted. Nothing is being recorded at the moment.');
  track.onunmute = () => onTrouble('');
  track.onended = recorder.onerror = () => stop(CUT_OFF);
  recorder.onstop = async () => {
    if (ended) return;
    ended = true;
    letGo(); soundFor('playback');
    await saving;
    finish();
    onEnd(why);
  };
  function stop(reason = '') {
    if (!asked && !ended) {
      asked = true; why = reason;
      if (recorder.state !== 'inactive') recorder.stop();
      setTimeout(() => recorder.onstop(), 1500);  // in case the browser never says that it has stopped
    }
    return finished;
  }
  recorder.start(SAVE_EVERY_MS); level.pass(true);
  return { stop, seconds: () => (now() - began) / 1000, level: level.now, heard: level.heard, mic: track.label || '' };
}

// How loud the microphone is right now, to show that it is really picking something up. heard() is null when unknown.
function listenIn() {
  let ctx, meter, samples, tap, passing = false, peak = 0;
  try { ctx = new AudioContext(); ctx.resume?.().catch(() => {}); } catch { /* recording works without it */ }
  const read = () => {
    if (!meter || ctx.state !== 'running') return null;
    meter.getFloatTimeDomainData(samples);
    let top = 0; for (const x of samples) top = Math.max(top, Math.abs(x));
    peak = Math.max(peak, top);
    return top;
  };
  let timer = 0;
  return {
    attach(stream, onSound) {
      if (!ctx) return;
      ctx.resume?.().catch(() => {});  // allowed once the microphone is on, even without a tap
      try { meter = ctx.createAnalyser(); meter.fftSize = 2048; samples = new Float32Array(2048); const from = ctx.createMediaStreamSource(stream); from.connect(meter); timer = setInterval(read, 40);
        // An old but dependable way to get at the sound: large pieces, so that a busy screen doesn't lose any.
        if (onSound && ctx.createScriptProcessor) { tap = ctx.createScriptProcessor(16384, 1, 1); tap.onaudioprocess = e => { if (passing) onSound(e.inputBuffer.getChannelData(0).slice(), ctx.sampleRate); }; from.connect(tap); tap.connect(ctx.destination); }
      } catch { meter = null; }
    },
    pass(on) { passing = on; },
    now: read,
    async awake(wanted) { for (let t = 0; meter && wanted() && t < WAKE_UP_MS && !(read() > 0); t += 30) await new Promise(ok => setTimeout(ok, 30)); },
    heard: () => (!meter || ctx.state !== 'running' ? (peak >= HEARD ? true : null) : peak >= HEARD),
    close() { clearInterval(timer); passing = false; if (tap) { tap.onaudioprocess = null; tap.disconnect(); } meter = null; ctx?.close?.().catch(() => {}); },
  };
}
