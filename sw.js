/* Stack offline helper: keeps the app screen available without internet.
   Your money data is never cached here; it syncs with your Google Sheet. */
var CACHE = 'stack-v7';
var SHELL = ['/', '/index.html', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png', '/icons/maskable-512.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf('stack-v') === 0 && k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  // Something shared to Stack from another app (e.g. a myBCA receipt): keep it for a moment, then open Stack.
  if (req.method === 'POST' && new URL(req.url).pathname === '/share-target') {
    e.respondWith(req.formData().then(function (fd) {
      return caches.open('stack-share').then(function (c) {
        var meta = { title: String(fd.get('title') || ''), text: String(fd.get('text') || ''), url: String(fd.get('url') || ''), files: [], at: Date.now() };
        var jobs = [];
        fd.getAll('file').forEach(function (f, i) {
          if (!f || !f.size) return;
          meta.files.push({ key: '/share-file-' + i, name: f.name || '', type: f.type || '' });
          jobs.push(c.put('/share-file-' + i, new Response(f, { headers: { 'Content-Type': f.type || 'application/octet-stream' } })));
        });
        jobs.push(c.put('/share-meta', new Response(JSON.stringify(meta), { headers: { 'Content-Type': 'application/json' } })));
        jobs.push(c.put('/share-last', new Response(JSON.stringify({ at: meta.at, files: meta.files, text: meta.text ? meta.text.length : 0 }), { headers: { 'Content-Type': 'application/json' } })));
        return Promise.all(jobs);
      });
    }).then(function () { return Response.redirect('/?a=share', 303); }, function () { return Response.redirect('/?a=share', 303); }));
    return;
  }
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin === self.location.origin && url.pathname.indexOf('/s/') === 0) return; // the friends' split page has its own helper
  if (/script\.google\.com|googleusercontent\.com|googleapis\.com\/drive/.test(url.hostname + url.pathname)) return;
  var isPage = req.mode === 'navigate' || (url.origin === self.location.origin && (url.pathname === '/' || url.pathname === '/index.html'));
  if (isPage) {
    e.respondWith(fetch(req).then(function (res) {
      if (res.ok) { var copy = res.clone(); caches.open(CACHE).then(function (c) { c.put('/index.html', copy); }); }
      return res;
    }).catch(function () { return caches.match('/index.html'); }));
    return;
  }
  e.respondWith(caches.match(req).then(function (hit) {
    return hit || fetch(req).then(function (res) {
      if (res.ok || res.type === 'opaque') { var copy = res.clone(); caches.open(CACHE).then(function (c) { c.put(req, copy); }); }
      return res;
    });
  }));
});

/* Phone notifications (sent by your Apps Script through Firebase) */
self.addEventListener('push', function (e) {
  var d = {};
  try { var j = e.data ? e.data.json() : {}; d = j.data || j.notification || j; } catch (x) { d = { title: 'Stack', body: e.data ? e.data.text() : '' }; }
  var tell = function (msg) { return self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (l) { l.forEach(function (c) { try { c.postMessage(msg); } catch (x) {} }); }); };
  e.waitUntil(self.registration.showNotification(d.title || 'Stack', { body: d.body || '', icon: d.icon || '/icons/icon-192.png', badge: '/icons/badge-96.png', tag: d.tag || undefined, renotify: !!d.tag, data: { url: d.url || '/?a=split' } })
    .then(function () { return tell({ t: 'push-shown', title: d.title || '' }); }, function (err) { return tell({ t: 'push-error', err: String(err && err.message || err) }); }));
});
/* version 6: tells the open app when a notification arrives */
self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  var url = (e.notification.data && e.notification.data.url) || '/?a=split';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) { var c = list[i]; if (new URL(c.url).pathname.indexOf('/s/') !== 0 && 'focus' in c) return c.navigate(url).then(function (w) { return (w || c).focus(); }).catch(function () { return self.clients.openWindow(url); }); }
    return self.clients.openWindow(url);
  }));
});
