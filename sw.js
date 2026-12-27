// Keeps the app on the device so it opens without internet. The build fills in the version and the file list.
const VERSION = '8eb9cf993c47', FILES = ["app.css","core/api.js","core/config.js","core/days.js","core/fsrs.js","core/log.js","core/mushaf.js","core/picker.js","core/planner.js","core/repeatable.js","core/state.js","core/streak.js","core/sync.js","icons/icon-180.png","icons/icon-192.png","icons/icon-512.png","icons/icon-maskable.png","index.html","js/app.js","js/charts.js","js/device.js","js/dom.js","js/listen.js","js/mushaf.js","js/offline.js","js/recorder.js","js/star.js","js/store.js","js/util.js","js/views/add.js","js/views/done.js","js/views/home.js","js/views/preferences.js","js/views/progress.js","js/views/reports.js","js/views/review.js","js/views/settings.js","js/views/sync.js","js/views/today.js","manifest.webmanifest","phone.css"], SHELL = `hifz-app-${VERSION}`, PAGES = 'hifz-pages';

self.addEventListener('install', e => e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('hifz-app-') && k !== SHELL) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('message', e => { if (e.data === 'use-new-version') self.skipWaiting(); });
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
