const CACHE = 'work-time-v20';
const ASSETS = ['./', './index.html', './styles.css', './app.js?v=11', './utils.js', './storage.js', './records.js', './dialogs.js', './time.js', './normalize.js', './render.js', './handlers.js', './theme.js', './supabase.js', './supabase-auth.js', './calendar-view.js', './manifest.json'];
self.addEventListener('install', event => {
  // Keep the previous usable cache if installation cannot finish.
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS)));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('work-time-v') && key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  if(event.request.method !== 'GET' || new URL(event.request.url).origin !== self.location.origin) return;
  event.respondWith(fetch(event.request, {cache:'no-store'}).then(response => {
    if(response.ok) event.waitUntil(caches.open(CACHE).then(cache=>cache.put(event.request,response.clone())));
    return response;
  }).catch(()=>caches.match(event.request)));
});
