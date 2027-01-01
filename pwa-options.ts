/**
 * The installable guest app (#33, #96, D50). docs/code/28-guest-app.md
 * explains every choice; the short version:
 *
 * - Pages are network first: online, a guest always gets the latest page;
 *   offline, the last copy of a guest page they opened. Back office, sign-in
 *   and draft previews are never cached.
 * - A guest page that was never opened can't load with no signal: the worker
 *   answers with /offline.htm, precached, which lists the saved plans and the
 *   kept pages (#235, D185). It is a static file with its own script, so it needs
 *   nothing from the network. Its name ends .htm, not .html: @vite-pwa/nuxt
 *   writes every precached .html file without the extension (for prerendered pages), so
 *   /offline.html would be precached as /offline, which the server doesn't have.
 * - Build files (hashed, never change) are kept after first use; the
 *   public catalogue APIs are network first with a copy for offline.
 *   Prices (/api/stays, /api/plan/quote) and anything signed in are never
 *   cached. The plan itself lives in IndexedDB (usePlanStore).
 * - registerType "prompt": a new service worker waits until the guest taps
 *   Refresh on "A new version is ready" (AppUpdate), so nothing reloads
 *   under them mid-plan.
 * - Not named pwa.config.ts: the PWA module would load that file by itself.
 * - Reminders (#246, D149) have a worker of their own, /push/sw.js, scoped
 *   to /push/, so this one is unchanged by them. Background sync (D150): an interest sign-up,
 *   one on the guide or a save sent with no signal is kept on the phone and sent when the
 *   signal returns. Bookings, payments and anything with money or a hold are
 *   never queued: a guest must see those go through, or try again.
 * - NUXT_PWA_SELF_DESTROY=true at build is the kill switch if a release goes
 *   wrong: the module is turned off and /sw.js becomes a worker that empties
 *   its caches, unregisters and reloads open pages (server/sw-self-destroy.ts).
 *   The module's own selfDestroying option is gone in v2, so it's ours.
 */
import { appManifest } from './layers/themes/shared/utils/appManifest'
import { siteBrand } from './layers/themes/shared/utils/siteBrand'

/** The platform's brand when the site was built (#870, D355): a new name needs a redeploy, which Railway does when a variable changes */
const brand = siteBrand()

export const pwaOff = process.env.NUXT_PWA_SELF_DESTROY === 'true'

/**
 * The only requests the worker keeps and sends later when there is no signal (D150).
 * The rule below repeats this as a literal: sw.js gets each urlPattern as text, so a
 * name from this file would be undefined there (the test checks every pattern alone)
 */
export const BACKGROUND_SYNC_PATHS = ['/api/interest', '/api/guide/tell', '/api/saves']

export const pwaOptions = {
  registerType: 'prompt' as const,
  disable: pwaOff,
  // What it holds, and why it starts at /open.htm: layers/themes/shared/utils/appManifest.ts (#980, D389)
  manifest: appManifest(brand),
  client: {
    // Look for a new service worker every hour while the app is open (AppUpdate also looks when it comes back to the front)
    periodicSyncForUpdates: 3600,
    // Keep Chrome's own install bar away; the footer's "Get the app" asks instead
    installPrompt: 'senchi:hide-install'
  },
  generateSW: {
    // Precache only the icons, the offline page and the app's first page (about 6 KB): pages and build files are cached as they're used, so installing costs a guest almost no data
    globPatterns: ['icons/*.png', 'offline.htm', 'offline.js', 'open.htm', 'open.js'],
    navigateFallback: null,
    cleanupOutdatedCaches: true,
    runtimeCaching: [
      {
        // Sent with no signal: kept on the phone (IndexedDB) and sent when it returns, for a day (D150).
        // Only these three: a sign-up, an occasion's or the guide's (#1128), skips a repeat, and a save is a count. Never a booking or a payment
        urlPattern: ({ url, sameOrigin }: { url: URL, sameOrigin: boolean }) => sameOrigin && /^\/api\/(?:interest|guide\/tell|saves)$/.test(url.pathname),
        method: 'POST' as const,
        handler: 'NetworkOnly' as const,
        options: { backgroundSync: { name: 'senchi-sends', options: { maxRetentionTime: 24 * 60 } } }
      },
      {
        // A treasure trail's page (#128): people keep it days before a walk with no signal, so it has a store of its own and lasts 60 days
        urlPattern: ({ request, url, sameOrigin }: { request: Request, url: URL, sameOrigin: boolean }) => sameOrigin && request.mode === 'navigate' && !url.searchParams.has('preview') && url.pathname.startsWith('/trail/'),
        handler: 'NetworkFirst' as const,
        options: { cacheName: 'senchi-trails', networkTimeoutSeconds: 4, precacheFallback: { fallbackURL: '/offline.htm' }, expiration: { maxEntries: 10, maxAgeSeconds: 60 * 24 * 3600 } }
      },
      {
        // The way to a gate (#1307, D484): opened at home, needed at the roadside with no signal. Always asked for first, so one that moved is right; the page keeps it, its photo and its code itself the first time (gateKept.ts)
        urlPattern: ({ request, url, sameOrigin }: { request: Request, url: URL, sameOrigin: boolean }) => sameOrigin && request.mode === 'navigate' && /^\/(?:at|gate)\//.test(url.pathname),
        handler: 'NetworkFirst' as const,
        options: { cacheName: 'senchi-gates', networkTimeoutSeconds: 4, precacheFallback: { fallbackURL: '/offline.htm' }, expiration: { maxEntries: 60, maxAgeSeconds: 60 * 24 * 3600 } }
      },
      {
        // A gate's photo never changes at its address, so the kept one is shown at once
        urlPattern: ({ url, sameOrigin }: { url: URL, sameOrigin: boolean }) => sameOrigin && url.pathname.startsWith('/api/gates/photo/'),
        handler: 'CacheFirst' as const,
        options: { cacheName: 'senchi-gate-photos', expiration: { maxEntries: 60, maxAgeSeconds: 60 * 24 * 3600 }, cacheableResponse: { statuses: [200] } }
      },
      {
        // A booking and a plan (#980): what the app on the home screen opens on, from weeks before the trip, so they are kept 60 days in a store of their own. Always the latest with a signal
        urlPattern: ({ request, url, sameOrigin }: { request: Request, url: URL, sameOrigin: boolean }) => sameOrigin && request.mode === 'navigate' && /^\/(?:booking|plan)\//.test(url.pathname),
        handler: 'NetworkFirst' as const,
        options: { cacheName: 'senchi-trips', networkTimeoutSeconds: 4, precacheFallback: { fallbackURL: '/offline.htm' }, expiration: { maxEntries: 12, maxAgeSeconds: 60 * 24 * 3600 } }
      },
      {
        // A family member's view (#1383): never kept, and with no signal the offline page rather than the browser's own error
        urlPattern: ({ request, url, sameOrigin }: { request: Request, url: URL, sameOrigin: boolean }) => sameOrigin && request.mode === 'navigate' && /^\/(?:(?:fr|es)\/)?live\//.test(url.pathname),
        handler: 'NetworkOnly' as const,
        options: { precacheFallback: { fallbackURL: '/offline.htm' } }
      },
      {
        // Guest pages, network first. Never the back office, sign-in, accounts, the API, a draft preview, a partner's agreement (#1105) or a family member's view, which must say nothing once stopped (#1383)
        urlPattern: ({ request, url, sameOrigin }: { request: Request, url: URL, sameOrigin: boolean }) => sameOrigin && request.mode === 'navigate'
          && !url.searchParams.has('preview')
          && !/^\/(?:(?:fr|es)\/)?(?:admin|host|scout|pin|accept-invitation|pricing|403|forgot-password|live|logout|reset-password|sign|signin|signup|upgrade|api|auth|_nuxt|offline\.htm)(?:\/|$)/.test(url.pathname),
        handler: 'NetworkFirst' as const,
        // A page that isn't kept and can't load shows the offline page, which lists what is saved on the phone (#235, D185)
        options: { cacheName: 'senchi-pages', networkTimeoutSeconds: 4, precacheFallback: { fallbackURL: '/offline.htm' }, expiration: { maxEntries: 40, maxAgeSeconds: 7 * 24 * 3600 } }
      },
      {
        // Build files have the content's hash in their name; keep them once used. builds/latest.json (the new-version check) always goes to the network
        urlPattern: ({ url, sameOrigin }: { url: URL, sameOrigin: boolean }) => sameOrigin && url.pathname.startsWith('/_nuxt/') && !url.pathname.startsWith('/_nuxt/builds/'),
        handler: 'CacheFirst' as const,
        options: { cacheName: 'senchi-build', expiration: { maxEntries: 300, maxAgeSeconds: 60 * 24 * 3600 } }
      },
      {
        // The public catalogue (published products, occasions, partners, treasure trails, exchange rates): fresh when online, the last copy offline
        urlPattern: ({ request, url, sameOrigin }: { request: Request, url: URL, sameOrigin: boolean }) => sameOrigin && request.method === 'GET'
          && !url.searchParams.has('preview')
          && /^\/api\/(?:experiences|themes|partners|trails|guide|fx|planner-rules)(?:\/|$)/.test(url.pathname),
        handler: 'NetworkFirst' as const,
        options: { cacheName: 'senchi-catalogue', networkTimeoutSeconds: 4, expiration: { maxEntries: 120, maxAgeSeconds: 24 * 3600 } }
      },
      {
        // Stock and partner photos
        urlPattern: /^https:\/\/images\.unsplash\.com\//,
        handler: 'CacheFirst' as const,
        options: { cacheName: 'senchi-photos', expiration: { maxEntries: 150, maxAgeSeconds: 30 * 24 * 3600 }, cacheableResponse: { statuses: [0, 200] } }
      }
    ]
  },
  devOptions: { enabled: false }
}
