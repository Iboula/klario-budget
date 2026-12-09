// Mon budget: offline support. Bump VERSION on each deploy (the deploy workflow does it).
const VERSION = 'budget-v10';
const SHELL = ['./', 'index.html', 'css/app.css', 'js/app.js', 'manifest.json', 'icon.svg', 'icon-192.png', 'icon-512.png',
  'vendor/ionic/ionic.esm.js', 'vendor/ionic/css/ionic.bundle.css', 'vendor/ionic/css/palettes/dark.system.css', 'vendor/chart.umd.js'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION && k !== 'budget-data').map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

// Vendor files never change for a given version: cache first.
// The app's own files (page, js, css): network first, so a manual deploy shows up at once; cache when offline.
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return;
  const put = res => { if (res.ok) { const c = res.clone(); caches.open(VERSION).then(k => k.put(r.mode === 'navigate' ? 'index.html' : r, c)); } return res; };
  if (u.pathname.includes('/vendor/')) {
    e.respondWith(caches.match(r).then(hit => hit || fetch(r).then(put)));
  } else {
    e.respondWith(fetch(r).then(put).catch(() => caches.match(r.mode === 'navigate' ? 'index.html' : r)));
  }
});

// Daily reminders while the app is closed (Chrome on Android, installed PWA).
const money = n => new Intl.NumberFormat('fr-CA', {style: 'currency', currency: 'CAD'}).format(n);
async function remind() {
  const c = await caches.open('budget-data');
  const r = await c.match('schedule.json');
  if (!r) return;
  const {sched} = await r.json();
  const now = new Date(), d = now.getDate(), last = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  for (const p of sched) {
    let gap = p.d - d; if (gap < 0) gap += last;
    if (gap > 2) continue;
    const when = gap === 0 ? "aujourd'hui" : gap === 1 ? 'demain' : 'dans 2 jours';
    await self.registration.showNotification('Prélèvement ' + when, {
      body: `${p.n} : ${money(p.a)}. Vérifiez que le compte est approvisionné.`,
      icon: 'icon-192.png', badge: 'icon-192.png', tag: `pre-${p.n}-${now.getMonth()}-${p.d}`
    });
  }
}
self.addEventListener('periodicsync', e => { if (e.tag === 'budget-alerts') e.waitUntil(remind()); });

// Web Push from the budget-api server (iPhone: installed PWA, iOS 16.4+)
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = {body: e.data && e.data.text()}; }
  e.waitUntil(self.registration.showNotification(d.title || 'Mon budget', {body: d.body || '', tag: d.tag, icon: 'icon-192.png', badge: 'icon-192.png'}));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(clients.matchAll({type: 'window'}).then(ws => ws.length ? ws[0].focus() : clients.openWindow('./')));
});
