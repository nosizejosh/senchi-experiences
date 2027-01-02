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

const holds = (held, later) => held === 'add' || held === 'place' || held === 'report' || held === 'check-in' || later === 'send' || (held === later && held !== 'photo') || ((held === 'send' || held === 'back') && ['back', 'pack', 'photo', 'photo-off'].includes(later))
const isLater = status => status === 401 || status === 403 || status === 408 || status === 425 || status === 429 || status >= 500
const FAILS_IN_A_ROW = 3
/** What somebody's safety can hang on goes before the rest (#1108) */
const goesFirst = kind => kind === 'report' || kind === 'check-in' || kind === 'check-out'
/** 0 is a safety report: before all, and never waiting behind a day's most of the others */
const turn = e => e.kind === 'report' && e.send?.body?.kind === 'safety' ? 0 : goesFirst(e.kind) ? 1 : 2
const isField = kind => goesFirst(kind) || kind === 'report-photo'
const isPicture = e => e.kind === 'photo' || e.kind === 'report-photo'

/** In order, past what is held up: the page's own (phoneQueue.ts), tried by the same tests */
async function inOrder(waiting, refused, deliver) {
  const held = refused.filter(e => e.kind !== 'send')
  const full = new Set()
  let failed = 0
  for (const e of [...waiting].sort((a, b) => turn(a) - turn(b))) {
    if ((full.has(e.kind) && turn(e)) || held.some(h => h.prospect === e.prospect && holds(h.kind, e.kind))) { held.push(e); continue }
    const went = await deliver(e)
    if (went === 'stop') return
    failed = went === 'held' ? failed + 1 : 0
    if (failed === FAILS_IN_A_ROW) return
    if (went === 'full') full.add(e.kind)
    if (went === 'held' || went === 'full' || (went === 'refused' && e.kind !== 'send')) held.push(e)
  }
}

async function request(db, e) {
  const headers = { 'x-scout': e.user }
  let body
  if (isPicture(e)) {
    const kept = await done(db.transaction('photos').objectStore('photos').get(e.send.photo.id))
    if (!kept) return null
    body = new FormData()
    body.set('id', e.send.photo.id)
    if (e.kind === 'photo') {
      body.set('kind', e.send.photo.kind)
      if (e.send.photo.takenBy) body.set('takenBy', e.send.photo.takenBy)
    if (e.send.told) body.set('told', e.send.told === 'host' ? '2' : '1')
    }
    body.set('photo', kept.blob, 'photo.jpg')
  }
  else if (e.send.body) {
    headers['content-type'] = 'application/json'
    body = JSON.stringify(e.send.body)
  }
  return await fetch(`/api/scout/${e.slug}/${e.send.path}`, { method: e.send.method, credentials: 'same-origin', headers, body, signal: AbortSignal.timeout(isPicture(e) ? 90000 : 30000) })
}

async function send() {
  const db = await open().catch(() => null)
  if (!db) return
  // Something we couldn't take now: thrown at the end, so the browser tries again later
  let later = false
  async function deliver(e) {
    if (!await done(db.transaction('queue').objectStore('queue').count(e.seq))) return 'done'
    let res
    try { res = await request(db, e) }
    catch (err) {
      if (!isPicture(e) || err.name !== 'TimeoutError') throw err
      later = true
      return 'held'
    }
    const taken = res && (res.ok || (e.kind === 'photo-off' && res.status === 404))
    // What the server has now, put in the phone's list in the same step (scoutStore.done)
    const view = taken && res.ok ? await res.json().catch(() => null) : null
    const answer = taken ? {} : res ? await res.json().catch(() => ({})) : { statusMessage: 'Its picture is no longer on this phone. Take it again.', data: { reason: 'gone' } }
    const about = answer.data || {}
    // The business was cleared for good: nothing about it stays on the phone (scoutStore.forget)
    if (about.reason === 'cleared') {
      const tx = db.transaction(['queue', 'stuck', 'photos', 'home'], 'readwrite')
      const each = (store, its) => {
        const r = tx.objectStore(store).openCursor()
        r.onsuccess = () => {
          const c = r.result
          if (!c) return
          if (its(c.value)) c.delete()
          c.continue()
        }
      }
      each('queue', q => q.slug === e.slug && q.prospect === e.prospect)
      each('stuck', s => s.slug === e.slug && s.entry.prospect === e.prospect)
      each('photos', p => p.prospect === e.prospect)
      const homes = tx.objectStore('home')
      const r = homes.get(e.slug)
      r.onsuccess = () => { if (r.result && r.result.home.user === e.user) homes.put({ ...r.result, home: { ...r.result.home, prospects: r.result.home.prospects.filter(p => p.id !== e.prospect) } }) }
      await written(tx)
      return 'done'
    }
    if (res && !taken && isLater(res.status)) {
      // Signed out, or someone else is signed in: it waits for the page, which says so
      if (res.status === 401 || res.status === 403) return 'stop'
      later = true
      return about.reason === 'day' ? 'full' : 'held'
    }
    const tx = db.transaction(['queue', 'photos', 'stuck', 'home'], 'readwrite')
    tx.objectStore('queue').delete(e.seq)
    if (taken && isPicture(e)) tx.objectStore('photos').delete(e.send.photo.id)
    // The starter place it settled leaves the list, and a place of ours joins its own (#1306)
    const settled = taken ? e.kind === 'starter-gone' ? e.prospect : (e.kind === 'add' || e.kind === 'place') && e.send.body.starter : null
    const place = e.kind === 'place' || e.kind === 'place-again'
    if (view || settled) {
      const homes = tx.objectStore('home')
      const r = homes.get(e.slug)
      r.onsuccess = () => {
        const kept = r.result
        if (!kept || kept.home.user !== e.user) return
        const home = { ...kept.home }
        if (settled && home.starter) home.starter = home.starter.filter(s => s.id !== settled)
        // Reports and check-ins (#1108): the answer is all the phone keeps of them
        if (view && isField(e.kind)) home.field = view
        else if (view && place) home.ours = [view, ...(home.ours || []).filter(p => p.id !== view.id)]
        else if (view && e.kind !== 'starter-gone') home.prospects = [view, ...home.prospects.filter(p => p.id !== view.id)]
        homes.put({ ...kept, home })
      }
    }
    if (!taken) tx.objectStore('stuck').put({ seq: e.seq, slug: e.slug, user: e.user, entry: e, said: answer.statusMessage || 'We couldn\'t take this one.', reason: about.reason || '', now: about.now || null, theirs: about.prospect || null })
    await written(tx)
    return taken ? 'done' : 'refused'
  }
  try {
    const waiting = await done(db.transaction('queue').objectStore('queue').getAll())
    const refused = (await done(db.transaction('stuck').objectStore('stuck').getAll())).map(s => s.entry)
    // Each person's on their own: another's wait until they are signed in here again
    for (const user of new Set(waiting.map(e => e.user))) await inOrder(waiting.filter(e => e.user === user), refused.filter(e => e.user === user), deliver)
    for (const c of await self.clients.matchAll({ type: 'window' })) c.postMessage({ type: 'sent' })
  }
  finally {
    db.close()
  }
  if (later) throw new Error('not all of it could go')
}
