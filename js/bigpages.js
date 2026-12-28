// Full screen: one mushaf page at a time, as large as the text fits. Swipe for the next page (to the right, as in a
// mushaf), pinch or press Zoom for a closer look, and tap ayahs just as on the small page.
import { el, fill } from './util.js';

const MOST = 4, STEPS = [1, 1.6, 2.4], MARGIN = 0.045;  // how far pinching goes, what Zoom steps through, room beside the text

// The part of the page worth showing: the text and its frame, without the outer margins.
function crop(p) {
  const r = p.ayahs.flatMap(a => a.rects), side = p.width * MARGIN;
  const x0 = Math.max(0, Math.min(...r.map(q => q[0])) - side), x1 = Math.min(p.width, Math.max(...r.map(q => q[0] + q[2])) + side);
  return { x0, w: Math.max(x1 - x0, p.width * 0.6), y0: p.height * 0.07, h: p.height * 0.86 };
}

// pages: as in pageView; view(page) draws one; foot() gives what goes under it. Returns {close, refresh, page}.
export function openBig({ pages, start = 0, view, foot = () => null, onClose = () => {}, what = 'Mushaf page, full screen' }) {
  let now = start, zoom = 1;
  const title = el('b', { 'aria-live': 'polite' }), place = el('span'), under = el('div', { class: 'big-foot' });
  const slides = pages.map(p => {
    const c = crop(p), sheet = view(p), box = el('div', { class: 'big-sheet', style: `aspect-ratio:${c.w}/${c.h}` }, sheet);
    sheet.classList.add('in-big'); sheet.style.cssText = `width:${100 * p.width / c.w}%;left:${-100 * c.x0 / c.w}%;top:${-100 * c.y0 / c.h}%`;
    sheet.querySelector('.label')?.remove();
    const s = el('div', { class: 'big-slide' }, box); s.box = box; return s;
  });
  const track = el('div', { class: 'big-track', tabindex: '-1' }, slides);
  const step = k => slides[Math.min(pages.length - 1, Math.max(0, now + k))].scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', inline: 'center', block: 'nearest' });
  const arrows = pages.length > 1 ? [el('button', { class: 'small', 'aria-label': 'Next page', onclick: () => step(1) }, '‹'), place, el('button', { class: 'small', 'aria-label': 'Page before', onclick: () => step(-1) }, '›')] : [];
  const closer = el('button', { class: 'small', onclick: () => setZoom(STEPS.find(z => z > zoom + 0.05) || 1) }, 'Zoom');
  const box = el('div', { class: 'fullpage', role: 'dialog', 'aria-modal': 'true', 'aria-label': what }, [
    el('div', { class: 'big-top' }, [el('button', { class: 'small', 'aria-label': 'Close full screen', onclick: () => close() }, '✕'), title, el('span', { class: 'big-tools' }, [...arrows, closer])]), track, under]);

  // Zooming widens the sheet inside its slide, which then scrolls; (fx, fy) is the point that stays put, from 0 to 1.
  function setZoom(z, fx = 0.5, fy = 0.3) {
    const s = slides[now], b = s.box, before = b.getBoundingClientRect(), at = s.getBoundingClientRect(), px = at.left + at.width * fx, py = at.top + at.height * fy;
    const u = (px - before.left) / before.width, v = (py - before.top) / before.height;
    zoom = Math.min(MOST, Math.max(1, z)); b.style.width = zoom === 1 ? '' : `${100 * zoom}%`; s.classList.toggle('near', zoom > 1);
    const after = b.getBoundingClientRect(); s.scrollLeft += after.left + u * after.width - px; s.scrollTop += after.top + v * after.height - py;
  }
  let pinch = null; const gap = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  track.addEventListener('touchstart', e => { if (e.touches.length === 2) pinch = { gap: gap(e.touches), zoom }; }, { passive: true });
  track.addEventListener('touchmove', e => {
    if (!pinch || e.touches.length !== 2) return;
    e.preventDefault(); const r = slides[now].getBoundingClientRect(), [a, b] = e.touches;
    setZoom(pinch.zoom * gap(e.touches) / pinch.gap, ((a.clientX + b.clientX) / 2 - r.left) / r.width, ((a.clientY + b.clientY) / 2 - r.top) / r.height);
  }, { passive: false });
  track.addEventListener('touchend', () => { pinch = null; }, { passive: true });

  const label = () => { title.textContent = `Page ${pages[now].page}`; place.textContent = `${now + 1} of ${pages.length}`; };
  const seen = new IntersectionObserver(list => { for (const x of list) if (x.isIntersecting && x.intersectionRatio > 0.6) { const k = slides.indexOf(x.target); if (k !== now) { setZoom(1); now = k; label(); } } }, { root: track, threshold: [0.61] });
  slides.forEach(s => seen.observe(s));
  const keys = e => { if (e.key === 'Escape') close(); else if (e.key === 'ArrowLeft') step(1); else if (e.key === 'ArrowRight') step(-1); };
  let open = true;
  function close() {
    if (!open) return;
    open = false; seen.disconnect(); removeEventListener('keydown', keys); removeEventListener('hashchange', close);
    box.remove(); document.documentElement.classList.remove('has-big'); onClose(now);
  }
  const refresh = () => fill(under, foot(close));
  addEventListener('keydown', keys); addEventListener('hashchange', close);
  document.body.append(box); document.documentElement.classList.add('has-big');
  label(); refresh(); slides[now].scrollIntoView({ inline: 'center', block: 'nearest' }); track.focus({ preventScroll: true });
  return { close, refresh, page: () => now, go: k => step(k - now) };
}
