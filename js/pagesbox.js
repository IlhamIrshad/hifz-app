// How far the mushaf pages have got, with a button to start, pause or carry on. Keeps itself up to date.
import { el, fill } from './util.js';
import { device, downloadPages, onStatus, pausePages } from './device.js';

const MB = 0.23;  // about what a page takes
export function pagesBox({ whenDone = null } = {}) {
  const box = el('section', { class: 'pages-box' }), count = el('span'), bar = el('progress', { 'aria-label': 'Mushaf pages saved' }), size = el('span');
  let drawn = null;
  const draw = () => {
    const p = device.pages, left = p.total - p.have;
    box.hidden = !device.key || !p.counted || (!left && !whenDone);
    if (box.hidden) return;
    count.textContent = `${p.have} of ${p.total}`; bar.max = p.total; bar.value = p.have; size.textContent = ` About ${Math.max(1, Math.round(left * MB))} MB to go.`;
    // only the numbers change from page to page: a button redrawn several times a second can't be tapped
    const now = JSON.stringify([p.busy, p.paused, p.problem, !left, !p.have]);
    if (now === drawn) return;
    drawn = now;
    if (!left) { fill(box, el('p', { class: 'fit' }, whenDone)); return; }
    fill(box, el('div', { class: 'through-words' }, [el('b', {}, p.busy ? 'Saving the whole mushaf' : 'Keep the whole mushaf here'), count]), bar,
      el('p', { class: 'muted small-note' }, [p.busy ? 'Keep Hifz open until it finishes. It only has to be done once.' : p.problem || (p.paused ? 'Paused.' : 'Do it once, on Wi-Fi, and every page opens without internet.'), size]),
      p.busy ? el('button', { onclick: pausePages }, 'Pause') : el('button', { class: 'btn primary', onclick: () => downloadPages({ asked: true }) }, p.have ? 'Download the rest' : 'Download all pages'));
  };
  draw();
  let seen = false;
  const stop = onStatus(() => { seen ||= box.isConnected; if (seen && !box.isConnected) stop(); else draw(); });
  return box;
}
