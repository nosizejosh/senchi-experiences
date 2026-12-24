/*
 * The host app's own service worker (#66, D311, the pattern of D149): scoped
 * to /host/, so the guest app's worker, its caches and its kill switch stay
 * as they are. Plain JavaScript: the browser loads it as it is.
 *
 * - The page and its build files are kept so Today opens with no signal. The
 *   page itself holds nothing about anyone; Today's data is in IndexedDB,
 *   written by the page (layers/booking/app/utils/hostStore.ts).
 * - A new page takes the old one's place only once every file it names is
 *   kept, so a signal lost halfway, or a new version that arrived while the
 *   old page was showing, never leaves a page that can't start.
 * - Taps waiting on the phone are sent when the browser says the signal is
 *   back, even with the app closed (Background Sync; elsewhere the page
 *   sends them when it is next open). Only taps: nothing here moves money.
 * - A new order's notification opens Today.
 */
const KEPT = 'senchi-host-v1'
const NEXT = 'senchi-host-next-v1'
const TAPS = 'senchi-host-taps'

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('senchi-host-') && k !== KEPT && k !== NEXT) await caches.delete(k)
  await self.clients.claim()
})()))

const pageKey = url => new URL(url).origin + new URL(url).pathname
const isBuild = url => url.pathname.startsWith('/_nuxt/') || url.pathname.startsWith('/_fonts/')

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return
  if (event.request.mode === 'navigate' && url.pathname.startsWith('/host/')) event.respondWith(page(event.request))
  else if (isBuild(url)) event.respondWith(build(event.request))
})

async function page(request) {
  const key = pageKey(request.url)
  const kept = await (await caches.open(KEPT)).match(key)
  const net = fetch(request).then(async (res) => {
    if (res.ok && !res.redirected) await (await caches.open(NEXT)).put(key, res.clone())
    return res
  })
  if (!kept) return net
  net.catch(() => {})
  // A weak signal: the kept page after 4 seconds, rather than a blank screen
  const slow = new Promise(resolve => setTimeout(() => resolve(kept.clone()), 4000))
  return Promise.race([net.then(res => res.status >= 500 ? kept.clone() : res).catch(() => kept.clone()), slow])
}

async function build(request) {
  const hit = await (await caches.open(KEPT)).match(request.url)
  return hit || fetch(request)
}

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'keep') event.waitUntil(keep(event.data.page, event.data.files))
})

/** The build files a page can't start without: its scripts, and the styles and modules it loads first */
const named = html => [...html.matchAll(/<(?:script|link)\b[^>]*>/g)].map(m => m[0])
  .filter(t => t.startsWith('<script') || /rel="(?:stylesheet|modulepreload)"/.test(t))
  .map(t => (t.match(/(?:src|href)="([^"]+)"/) || [])[1]).filter(Boolean)
  .map(u => new URL(u, self.location.origin)).filter(u => u.origin === self.location.origin && isBuild(u)).map(u => u.href)

/** The page says which files it is made of: keep them all, then the page, then drop what no longer belongs */
async function keep(pageUrl, files) {
  const kept = await caches.open(KEPT)
  const next = await caches.open(NEXT)
  const key = pageKey(pageUrl)
  const fresh = await next.match(key)
  const wanted = files.map(f => new URL(f, self.location.origin)).filter(u => u.origin === self.location.origin && isBuild(u)).map(u => u.href)
  for (const u of wanted) {
    if (await kept.match(u)) continue
    const res = await fetch(u)
    if (!res.ok) return
    await kept.put(u, res)
  }
  const now = fresh || await fetch(key, { credentials: 'same-origin' })
  if (!now.ok) return
  // The page asking may be older than the one that just arrived: that one is kept when it runs and names its own files
  if (named(await now.clone().text()).some(u => !wanted.includes(u))) return
  await kept.put(key, now)
  await next.delete(key)
  for (const r of await kept.keys()) if (isBuild(new URL(r.url)) && !wanted.includes(r.url)) await kept.delete(r)
}

/* ------------------------------------------------ taps, with the app closed */

const open = () => new Promise((resolve, reject) => {
  const r = indexedDB.open('senchi-host', 1)
  // The page makes the store; without it there is nothing to send
  r.onupgradeneeded = () => r.transaction.abort()
  r.onsuccess = () => resolve(r.result)
  r.onerror = () => reject(r.error)
})
const done = req => new Promise((resolve, reject) => {
  req.onsuccess = () => resolve(req.result)
  req.onerror = () => reject(req.error)
})

self.addEventListener('sync', (event) => {
  if (event.tag === TAPS) event.waitUntil(send())
})

async function send() {
  const db = await open().catch(() => null)
  if (!db) return
  try {
    const all = await done(db.transaction('taps').objectStore('taps').getAll())
    for (const slug of new Set(all.map(t => t.slug))) {
      const mine = all.filter(t => t.slug === slug).slice(0, 100)
      const res = await fetch(`/api/host/${slug}/in-stay/taps`, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ user: mine[0].user, taps: mine.filter(t => t.user === mine[0].user).map(t => t.tap) }) })
      // No answer throws, and the browser tries again later. A refusal (signed out) waits for the page, which says so
      if (!res.ok) continue
      const { results } = await res.json()
      const tx = db.transaction(['taps', 'missed'], 'readwrite')
      for (const r of results) {
        const t = mine.find(x => x.tap.id === r.id)
        tx.objectStore('taps').delete(r.id)
        if (r.result === 'too_late' && t) tx.objectStore('missed').put(t)
      }
      await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error) })
    }
    for (const c of await self.clients.matchAll({ type: 'window' })) c.postMessage({ type: 'sent' })
  }
  finally {
    db.close()
  }
}

/* -------------------------------------------------------------- new orders */

self.addEventListener('push', (event) => {
  let d = {}
  try { d = event.data ? event.data.json() : {} }
  catch { d = {} }
  event.waitUntil(Promise.all([
    self.registration.showNotification(typeof d.title === 'string' && d.title ? d.title.slice(0, 120) : 'A new order', {
      body: typeof d.body === 'string' ? d.body.slice(0, 240) : '', icon: '/icons/icon-192.png', badge: '/icons/icon-192.png',
      tag: typeof d.tag === 'string' ? d.tag : undefined, data: { url: typeof d.url === 'string' ? d.url : '/' }
    }),
    self.clients.matchAll({ type: 'window' }).then(list => list.forEach(c => c.postMessage({ type: 'order' })))
  ]))
})
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin)
  if (url.origin !== self.location.origin || !url.pathname.startsWith('/host/')) return
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) if (pageKey(c.url) === url.href && 'focus' in c) return c.focus()
    return self.clients.openWindow(url.href)
  }))
})
