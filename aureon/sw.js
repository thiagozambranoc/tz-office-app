/* TZ OFFICE: guarda a "casca" do app para abrir rápido. Dados e vídeos sempre vêm ao vivo do Supabase. */
const CACHE = 'tz-office-au-20261217200837';
const CASCA = ['./', 'index.html', 'app.js', 'supabase.js', 'manifest.webmanifest', 'icone-180.png', 'icone-192.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CASCA)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  // rede primeiro (app sempre atualizado); sem internet, usa a cópia guardada
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => {
    const copia = r.clone();
    caches.open(CACHE).then(c => c.put(e.request, copia));
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});

/* notificações (lead novo, vídeo pronto, vídeo postado) */
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { corpo: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.titulo || 'TZ OFFICE', {
    body: d.corpo || '', icon: 'icone-192.png', badge: 'icone-192.png', data: { url: d.url || './' },
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(ws => {
    const alvo = new URL(e.notification.data.url, self.registration.scope).href;
    for (const w of ws) { if ('focus' in w) { w.navigate(alvo); return w.focus(); } }
    return self.clients.openWindow(alvo);
  }));
});
