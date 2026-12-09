// Mon budget: offline shell. Bump VERSION on each deploy.
const VERSION = 'budget-v9';
const SHELL = ['./', 'index.html', 'manifest.json', 'icon.svg', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// Network first for the page (fresh deploys), cache first for everything else.
self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET') return;
  if (r.mode === 'navigate') {
    e.respondWith(fetch(r).then(res => { const c = res.clone(); caches.open(VERSION).then(k => k.put('index.html', c)); return res; }).catch(() => caches.match('index.html')));
    return;
  }
  e.respondWith(caches.match(r).then(hit => hit || fetch(r).then(res => {
    if (res.ok && new URL(r.url).origin === location.origin) { const c = res.clone(); caches.open(VERSION).then(k => k.put(r, c)); }
    return res;
  })));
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
    let gap = p.d - d; if (gap < 0) gap += last;   // wraps to next month
    if (gap > 2) continue;
    const when = gap === 0 ? "aujourd'hui" : gap === 1 ? 'demain' : 'dans 2 jours';
    await self.registration.showNotification('Prélèvement ' + when, {
      body: `${p.n} : ${money(p.a)}. Vérifiez que le compte est approvisionné.`,
      icon: 'icon-192.png', badge: 'icon-192.png',
      tag: `pre-${p.n}-${now.getMonth()}-${p.d}`   // one per debit per month
    });
  }
}
self.addEventListener('periodicsync', e => { if (e.tag === 'budget-alerts') e.waitUntil(remind()); });
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(clients.matchAll({type: 'window'}).then(ws => ws.length ? ws[0].focus() : clients.openWindow('./')));
});

// Web Push from the budget-api server (iPhone: installed PWA, iOS 16.4+)
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = {body: e.data && e.data.text()}; }
  e.waitUntil(self.registration.showNotification(d.title || 'Mon budget', {body: d.body || '', tag: d.tag, icon: 'icon-192.png', badge: 'icon-192.png'}));
});
