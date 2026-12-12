// Blood of Icetear Stories. This exists only so the app can be installed to a
// home screen, which needs a service worker. It caches nothing on purpose, so
// the phone always gets the newest version of the app and the story.

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  if (event.request.mode === 'navigate') {
    event.respondWith(fetch(event.request, { cache: 'no-store' }));
  }
});
