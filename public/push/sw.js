/*
 * Reminders on the phone (#246, D149): a service worker of its own, scoped to
 * /push/ where no page lives, so it never caches or controls a page and the
 * app's worker (pwa-options.ts) stays as it is. The booking page registers it
 * when the guest taps "Remind me on this phone" and subscribes to push on its
 * registration, so pushes arrive here. Shows each one and opens the booking
 * when it is tapped. Only links on this site are opened; a push names no
 * guest. Plain JavaScript: the browser loads it as it is.
 */
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()))

self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  }
  catch {
    data = {}
  }
  const title = typeof data.title === 'string' && data.title ? data.title.slice(0, 120) : 'A reminder about your trip'
  event.waitUntil(self.registration.showNotification(title, {
    body: typeof data.body === 'string' ? data.body.slice(0, 240) : '',
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    tag: typeof data.tag === 'string' ? data.tag : undefined,
    data: { url: typeof data.url === 'string' ? data.url : '/' }
  }))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  let url
  try {
    url = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin)
  }
  catch {
    url = new URL('/', self.location.origin)
  }
  if (url.origin !== self.location.origin) url = new URL('/', self.location.origin)
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) {
      if (c.url === url.href && 'focus' in c) return c.focus()
    }
    return self.clients.openWindow(url.href)
  }))
})
