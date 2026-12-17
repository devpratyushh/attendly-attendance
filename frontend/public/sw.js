import { store } from './offline-core.js';
import { createSyncEngine } from './sync-engine.js';
const CACHE = 'attendly-shell-' + "__ATTENDLY_VERSION__";
const ASSETS = [/* __ATTENDLY_ASSETS__ */];
self.addEventListener('install', event => {
  // Installation fails atomically if any required lazy chunk is unavailable.
  // Wait for old tabs to close before activating a new build.
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS)));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key =>
    (key.startsWith('facerecog-') || key.startsWith('attendly-shell-')) && key !== CACHE
  ).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('message', event => {
  if (event.data === 'OFFLINE_STATUS') event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const ready = ASSETS.length > 0 && (await Promise.all(ASSETS.map(path => cache.match(path)))).every(Boolean);
    event.ports[0]?.postMessage({ ready });
  })());
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || event.request.method !== 'GET') return;
  // Never put account responses or private media in the public shell cache.
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/static/')) return;
  if (event.request.mode === 'navigate') {
    event.respondWith(caches.open(CACHE).then(async cache =>
      (await cache.match('/index.html')) || fetch(event.request)));
  } else if (ASSETS.includes(url.pathname)) {
    event.respondWith(caches.open(CACHE).then(async cache =>
      (await cache.match(url.pathname)) || fetch(event.request)));
  }
});
self.addEventListener('sync', event => {
  if (!event.tag.startsWith('attendance:')) return;
  const owner = Number(event.tag.split(':')[1]);
  event.waitUntil((async () => {
    await createSyncEngine().sync(owner);
    const windows = await self.clients.matchAll({ type: 'window' });
    windows.forEach(client => client.postMessage('ATTENDANCE_QUEUE_CHANGED'));
    const jobs = await store.jobs(owner);
    if (jobs.some(job => job.ready && ['failed', 'saved_offline', 'waiting_sync'].includes(job.state))) throw new Error('Pending attendance will retry when the browser permits');
  })());
});
