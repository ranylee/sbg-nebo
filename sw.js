/* Небо проекта: работа без сети. Сначала сеть, при обрыве — последняя сохранённая версия. */
var CACHE = 'nebo-df0f4d89bf';
var SHELL = ['./', 'index.html', 'style.css?v=df0f4d89bf', 'app.js?v=df0f4d89bf', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/apple-touch-icon.png'];
self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.map(function (k) {
      if (k === CACHE) return null;
      // данные (.enc) переносим из старого кэша, чтобы без сети открывалась последняя версия
      return caches.open(k).then(function (old) {
        return old.keys().then(function (rs) {
          return Promise.all(rs.filter(function (r) { return /\/data\/[0-9a-f]+\.enc$/.test(r.url); }).map(function (r) {
            return old.match(r).then(function (res) { return caches.open(CACHE).then(function (c) { return c.match(r).then(function (have) { return have ? null : c.put(r, res); }); }); });
          }));
        }).then(function () { return caches.delete(k); });
      });
    }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  var key = req.mode === 'navigate' ? 'index.html' : req;
  e.respondWith(
    fetch(req, { cache: 'no-cache' }).then(function (res) {
      if (res.ok) { var copy = res.clone(); caches.open(CACHE).then(function (c) { c.put(key, copy); }); }
      return res;
    }).catch(function () {
      return caches.match(key, { ignoreSearch: req.mode === 'navigate' }).then(function (hit) { return hit || Response.error(); });
    })
  );
});
