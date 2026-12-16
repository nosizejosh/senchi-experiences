/*
 * The offline page's list (#235, D185, docs/code/28-guest-app.md). A static file, not a
 * Nuxt page, so it needs nothing from the network but itself: the service worker
 * precaches offline.htm and this file, and serves the page when a guest page that
 * isn't kept can't load. It reads only what is on the phone: plans from IndexedDB
 * (the planner's own store, `senchi-planner`) and the pages in the `senchi-pages`
 * cache. It writes names with textContent, never as HTML.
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
            resolve((all.result || []).filter(function (p) { return p && typeof p.theme === 'string' && /^[a-z0-9-]+$/.test(p.theme) && typeof p.date === 'string' }))
          }
          all.onerror = function () { db.close(); resolve([]) }
        }
      }
      catch (e) { resolve([]) }
    })
  }

  // The pages the worker kept, with the title each one had
  function pages() {
    if (!('caches' in window)) return Promise.resolve([])
    return caches.open('senchi-pages').then(function (cache) {
      return cache.keys().then(function (reqs) {
        var here = location.origin
        return Promise.all(reqs.map(function (r) {
          var u = new URL(r.url)
          if (u.origin !== here || u.pathname === '/offline.htm') return null
          return cache.match(r).then(function (res) {
            return res ? res.text() : ''
          }).then(function (html) {
            var m = /<title[^>]*>([^<]*)<\/title>/i.exec(html)
            var title = m ? m[1].replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim() : ''
            return { path: u.pathname + u.search, title: title || (u.pathname === '/' ? 'Home' : words(u.pathname.split('/').filter(Boolean).pop())) }
          }).catch(function () { return null })
        }))
      })
    }).then(function (list) {
      return list.filter(Boolean)
    }).catch(function () { return [] })
  }

  Promise.all([plans(), pages()]).then(function (r) {
    var saved = r[0].sort(function (a, b) { return String(b.savedAt || '').localeCompare(String(a.savedAt || '')) })
    var kept = r[1]
    saved.forEach(function (p) {
      var bits = [when(p.date)]
      if (p.guests) bits.push(p.guests + (p.guests === 1 ? ' person' : ' people'))
      if (p.stops && p.stops.length) bits.push(p.stops.length + (p.stops.length === 1 ? ' stop' : ' stops'))
      row($('plan-list'), '/plan/' + p.theme, typeof p.name === 'string' && p.name ? p.name : words(p.theme), bits.filter(Boolean).join(' · '))
    })
    kept.forEach(function (p) { row($('page-list'), p.path, p.title, '') })
    $('plans').hidden = !saved.length
    $('pages').hidden = !kept.length
    $('empty').hidden = !!(saved.length || kept.length)
  })
})()
