// Keeps the app on the device so it opens without internet. The build fills in the version and the file list.
const VERSION = 'bf7f2fc35e3d', FILES = ["app.css","core/api.js","core/checks.js","core/config.js","core/days.js","core/fsrs.js","core/goal.js","core/insights.js","core/leaps.js","core/listening.js","core/log.js","core/mushaf.js","core/picker.js","core/planner.js","core/reminders.js","core/repeatable.js","core/similar.js","core/state.js","core/streak.js","core/sync.js","core/upnext.js","data/similar.json","icons/icon-180.png","icons/icon-192.png","icons/icon-512.png","icons/icon-maskable.png","index.html","js/app.js","js/ayahsheet.js","js/bigpages.js","js/charts.js","js/device.js","js/dom.js","js/fetchall.js","js/goalbox.js","js/goalworker.js","js/join.js","js/listen.js","js/listener-files.js","js/listener-worker.js","js/listener.js","js/mushaf.js","js/offline.js","js/pagecolours.js","js/pagesbox.js","js/peek.js","js/placesbox.js","js/recorder.js","js/remind.js","js/star.js","js/store.js","js/util.js","js/views/add.js","js/views/checks.js","js/views/choose.js","js/views/done.js","js/views/goal.js","js/views/home.js","js/views/ontime.js","js/views/overview.js","js/views/place.js","js/views/preferences.js","js/views/reports.js","js/views/review.js","js/views/settings.js","js/views/sound.js","js/views/spots.js","js/views/sync.js","js/views/today.js","manifest.webmanifest","phone.css"], SHELL = `hifz-app-${VERSION}`, PAGES = 'hifz-pages';

self.addEventListener('install', e => e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('hifz-app-') && k !== SHELL) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('message', e => { if (e.data === 'use-new-version') self.skipWaiting(); });

// ------------------------------------------------------------------ reminders
// Has this device got a passage for that day that the sender could not know about yet?
const revisedHere = day => new Promise(ok => {
  const r = indexedDB.open('hifz', 1);
  r.onupgradeneeded = () => r.transaction.abort();  // nothing stored here: leave it that way
  r.onerror = () => ok(false);
  r.onsuccess = () => {
    const q = r.result.transaction('events').objectStore('events').getAll();
    q.onerror = () => { r.result.close(); ok(false); };
    q.onsuccess = () => { r.result.close(); const undone = new Set(q.result.filter(e => e.type === 'undo').map(e => e.target)); ok(q.result.some(e => e.type === 'submit' && e.day === day && !undone.has(e.id))); };
  };
});
self.addEventListener('push', e => e.waitUntil((async () => {
  let m = {};
  try { m = e.data.json(); } catch { /* shown as a plain reminder */ }
  if (!m.test && m.day && await revisedHere(m.day).catch(() => false)) m = { ...m, title: 'Today is already done', body: 'Open Hifz with internet so your revision syncs.', left: undefined };
  // every push has to show something, or the phone takes the permission away
  await self.registration.showNotification(m.title || 'Hifz', { body: m.body || 'Your next passage is ready.', tag: `hifz-${m.kind || 'note'}`, icon: 'icons/icon-192.png', lang: 'en' });
  if (m.left >= 0) await self.navigator.setAppBadge?.(m.left).catch(() => {});
})()));
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: 'window' });
    if (open) await open.focus().catch(() => {}); else await self.clients.openWindow(self.registration.scope);
  })());
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  const bare = url.origin + url.pathname;
  if (/\/pages\/p\d+\.webp$/.test(url.pathname)) {
    e.respondWith(caches.open(PAGES).then(c => c.match(bare)).then(r => r || new Response('', { status: 404 })));
  } else {
    const want = e.request.mode === 'navigate' ? new URL('index.html', self.registration.scope).href : bare;
    e.respondWith(caches.open(SHELL).then(c => c.match(want)).then(r => r || fetch(e.request)));
  }
});
