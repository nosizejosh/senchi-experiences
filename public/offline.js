/*
 * The offline page's list (#235, D185, docs/code/28-guest-app.md). A static file, not a
 * Nuxt page, so it needs nothing from the network but itself: the service worker
 * precaches offline.htm and this file, and serves the page when a guest page that
 * isn't kept can't load. It reads only what is on the phone: plans from IndexedDB
 * (the planner's own store, `senchi-planner`) and the pages in the `senchi-pages`,
 * `senchi-trips` and `senchi-trails` caches. It writes names with textContent, never as HTML.
 */
(function () {
  var $ = function (id) { return document.getElementById(id) }
  $('again').addEventListener('click', function () { location.reload() })

  function row(list, href, title, note) {
    var li = document.createElement('li')
    var a = document.createElement('a')
    a.className = 'item'
    a.href = href
    var s = document.createElement('strong')
    s.textContent = title
    a.appendChild(s)
    if (note) {
      var n = document.createElement('span')
      n.textContent = note
      a.appendChild(n)
    }
    li.appendChild(a)
    list.appendChild(li)
  }

  function words(slug) {
    var t = String(slug).replace(/-/g, ' ')
    return t.charAt(0).toUpperCase() + t.slice(1)
  }

  function when(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''))
    if (!m) return ''
    var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]))
    return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
  }

  // A plan per occasion, kept by the planner; deck records ("deck:…") share the store and are skipped
  function plans() {
    return new Promise(function (resolve) {
      try {
        if (!('indexedDB' in window)) return resolve([])
        var req = indexedDB.open('senchi-planner')
        req.onerror = function () { resolve([]) }
        // Opening a database that doesn't exist would create an empty one without our store: leave no trace
        req.onupgradeneeded = function () { req.transaction.abort() }
        req.onsuccess = function () {
          var db = req.result
          if (!db.objectStoreNames.contains('plans')) { db.close(); return resolve([]) }
          var all = db.transaction('plans', 'readonly').objectStore('plans').getAll()
          all.onsuccess = function () {
            db.close()
            resolve((all.result || []).filter(function (p) { return p && typeof p.theme === 'string' && /^[a-z0-9-]+$/.test(p.theme) && /^\d{4}-\d{2}-\d{2}/.test(p.date) }))
          }
          all.onerror = function () { db.close(); resolve([]) }
        }
      }
      catch (e) { resolve([]) }
    })
  }

  // The first few KB of a cached page: its <title> is in the head, and reading 40 whole pages would be slow on a weak phone
  function head(res) {
    if (!res.body || !res.body.getReader) return Promise.resolve('')
    var reader = res.body.getReader()
    var dec = new TextDecoder()
    var text = ''
    function step() {
      return reader.read().then(function (r) {
        if (r.done) return text
        text += dec.decode(r.value, { stream: true })
        if (text.length >= 8192) { reader.cancel(); return text }
        return step()
      })
    }
    return step().catch(function () { return text })
  }

  // The pages the worker kept, with the title each one had. Entries the worker would no longer serve (older than the days it keeps them) are left out
  function pagesIn(name, days) {
    var LIFE = days * 24 * 3600 * 1000
    return caches.open(name).then(function (cache) {
      return cache.keys().then(function (reqs) {
        var seen = {}
        return Promise.all(reqs.map(function (r) {
          var u = new URL(r.url)
          // Same site only, and never a path that would read as another site's address ("//host")
          if (u.origin !== location.origin || u.pathname === '/offline.htm' || u.pathname.indexOf('//') === 0 || seen[u.pathname]) return null
          seen[u.pathname] = true
          // A family member's view isn't kept any more (#1383): one kept before goes
          if (/^\/(?:(?:fr|es)\/)?live\//.test(u.pathname)) return cache.delete(r).then(function () { return null }, function () { return null })
          return cache.match(r).then(function (res) {
            if (!res) return null
            var at = Date.parse(res.headers.get('date') || '')
            if (at && Date.now() - at > LIFE) return null
            return head(res).then(function (html) {
              // DOMParser makes an inert document: no script runs, and the title comes out as text with its entities decoded
              var title = new DOMParser().parseFromString(html, 'text/html').title.replace(/\s+/g, ' ').trim()
              // A booking opens only with its link's token (#980)
              return { path: u.pathname + (u.pathname.indexOf('/booking/') === 0 ? u.search : ''), title: title || (u.pathname === '/' ? 'Home' : words(u.pathname.split('/').filter(Boolean).pop())) }
            })
          }).catch(function () { return null })
        }))
      })
    }).then(function (list) {
      return list.filter(Boolean)
    }).catch(function () { return [] })
  }

  // An occasion whose address isn't its id: the same list as occasionAddress.ts, which this page can't load (D356)
  var ADDRESS = { 'stay-by-the-volta': 'stay-at-senchi' }
  var NAME = { 'stay-by-the-volta': 'A stay at Senchi' }

  // A booking, a plan and a treasure trail kept for a walk last longer (pwa-options.ts, #980, #128)
  function pages() {
    if (!('caches' in window)) return Promise.resolve([])
    return Promise.all([pagesIn('senchi-trips', 60), pagesIn('senchi-trails', 60), pagesIn('senchi-pages', 7)]).then(function (r) { return r[0].concat(r[1], r[2]) })
  }

  Promise.all([plans(), pages()]).then(function (r) {
    var saved = r[0].sort(function (a, b) { return String(b.savedAt || '').localeCompare(String(a.savedAt || '')) })
    var kept = r[1]
    saved.forEach(function (p) {
      var bits = [when(p.date)]
      if (typeof p.guests === 'number' && p.guests > 0) bits.push(p.guests + (p.guests === 1 ? ' person' : ' people'))
      if (Array.isArray(p.stops) && p.stops.length) bits.push(p.stops.length + (p.stops.length === 1 ? ' stop' : ' stops'))
      row($('plan-list'), '/plan/' + (ADDRESS[p.theme] || p.theme), typeof p.name === 'string' && p.name ? p.name : NAME[p.theme] || words(p.theme), bits.filter(Boolean).join(' · '))
    })
    kept.forEach(function (p) { row($('page-list'), p.path, p.title, '') })
    $('plans').hidden = !saved.length
    $('pages').hidden = !kept.length
    $('empty').hidden = !!(saved.length || kept.length)
  })
})()
