/*
 * Scout mode's own service worker (#1103, D443, the pattern of D311): scoped
 * to /scout/, so the guest app's worker and the host app's stay as they are.
 * Plain JavaScript: the browser loads it as it is.
 *
 * - The page and its build files are kept so it opens with no signal. The page
 *   itself holds nothing about anyone; what the server gave is in IndexedDB,
 *   written by the page (layers/field/app/utils/scoutStore.ts).
 * - A new page takes the old one's place only once every file it names is kept.
 * - What waits on the phone is sent when the browser says the signal is back,
 *   even with the app closed (Background Sync; elsewhere the page sends it when
 *   it is next open). What the server refuses is kept for the scout to settle.
 *   The rules are the page's: `holds` and `isLater` in
 *   layers/field/shared/utils/phoneQueue.ts, held together by a unit test.
 */
const KEPT = 'senchi-scout-v1'
const NEXT = 'senchi-scout-next-v1'
const TAG = 'senchi-scout-send'

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('senchi-scout-') && k !== KEPT && k !== NEXT) await caches.delete(k)
  await self.clients.claim()
})()))

const pageKey = url => new URL(url).origin + new URL(url).pathname
const isBuild = url => url.pathname.startsWith('/_nuxt/') || url.pathname.startsWith('/_fonts/')

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return
  if (event.request.mode === 'navigate' && url.pathname.startsWith('/scout/')) event.respondWith(page(event.request))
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

/* ------------------------------------------- what waits, with the app closed */

const open = () => new Promise((resolve, reject) => {
  const r = indexedDB.open('senchi-scout', 1)
  // The page makes the stores; without them there is nothing to send
  r.onupgradeneeded = () => r.transaction.abort()
  r.onsuccess = () => resolve(r.result)
  r.onerror = () => reject(r.error)
})
const done = req => new Promise((resolve, reject) => {
  req.onsuccess = () => resolve(req.result)
  req.onerror = () => reject(req.error)
})
const written = tx => new Promise((resolve, reject) => {
  tx.oncomplete = resolve
  tx.onerror = tx.onabort = () => reject(tx.error)
})

self.addEventListener('sync', (event) => {
  // One sender at a time: the page may be sending the same things
  if (event.tag === TAG) event.waitUntil(self.navigator.locks ? self.navigator.locks.request(TAG, send) : send())
})

const holds = (held, later) => held === 'add' || later === 'send' || (held === later && held !== 'photo')
const isLater = status => status === 401 || status === 403 || status === 408 || status === 425 || status === 429 || status >= 500

async function request(db, e) {
  const headers = { 'x-scout': e.user }
  let body
  if (e.kind === 'photo') {
    const kept = await done(db.transaction('photos').objectStore('photos').get(e.send.photo.id))
    // Its picture is gone from the phone: nothing is left to send
    if (!kept) return null
    body = new FormData()
    body.set('id', e.send.photo.id)
    body.set('kind', e.send.photo.kind)
    if (e.send.photo.takenBy) body.set('takenBy', e.send.photo.takenBy)
    body.set('photo', kept.blob, 'photo.jpg')
  }
  else if (e.send.body) {
    headers['content-type'] = 'application/json'
    body = JSON.stringify(e.send.body)
  }
  return await fetch(`/api/scout/${e.slug}/${e.send.path}`, { method: e.send.method, credentials: 'same-origin', headers, body, signal: AbortSignal.timeout(e.kind === 'photo' ? 90000 : 30000) })
}

async function send() {
  const db = await open().catch(() => null)
  if (!db) return
  try {
    const held = (await done(db.transaction('stuck').objectStore('stuck').getAll())).map(s => s.entry)
    // Whose things wait until they are signed in here again
    const others = new Set()
    for (const e of await done(db.transaction('queue').objectStore('queue').getAll())) {
      if (others.has(e.user) || held.some(h => h.prospect === e.prospect && holds(h.kind, e.kind))) continue
      // No answer throws, and the browser tries again later
      const res = await request(db, e)
      const answer = res && !res.ok ? await res.json().catch(() => ({})) : {}
      const why = (answer.data && answer.data.reason) || ''
      if (res && !res.ok && isLater(res.status)) {
        if (why === 'person') others.add(e.user)
        // Too many for now holds up its own prospect; anything else holds up everything, and the page says why
        else if (res.status === 429) held.push(e)
        else break
        continue
      }
      const tx = db.transaction(['queue', 'photos', 'stuck'], 'readwrite')
      tx.objectStore('queue').delete(e.seq)
      if (!res || res.ok || (e.kind === 'photo-off' && res.status === 404)) {
        if (e.kind === 'photo') tx.objectStore('photos').delete(e.send.photo.id)
      }
      else {
        held.push(e)
        tx.objectStore('stuck').put({ seq: e.seq, slug: e.slug, user: e.user, entry: e, said: answer.statusMessage || 'We couldn\'t take this one.', reason: why, now: (answer.data && answer.data.now) || null, theirs: (answer.data && answer.data.prospect) || null })
      }
      await written(tx)
    }
    for (const c of await self.clients.matchAll({ type: 'window' })) c.postMessage({ type: 'sent' })
  }
  finally {
    db.close()
  }
}
