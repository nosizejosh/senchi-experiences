/**
 * The kill switch for the installed app (#33, D50), served as /sw.js only
 * when the site is built with NUXT_PWA_SELF_DESTROY=true. A phone that has
 * the old service worker fetches this on its next update check; it takes
 * over at once, deletes every cache, unregisters itself and reloads open
 * pages, which then come straight from the server. docs/code/28-guest-app.md
 */
const SCRIPT = `self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) await caches.delete(key)
    await self.registration.unregister()
    for (const client of await self.clients.matchAll({ type: 'window' })) client.navigate(client.url)
  })())
})
`

export default defineEventHandler((event) => {
  setResponseHeaders(event, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache, no-store, must-revalidate' })
  return SCRIPT
})
