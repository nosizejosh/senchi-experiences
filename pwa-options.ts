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
 *   to /push/, so this one is unchanged by them. Background sync (D150): an interest sign-up
 *   or a save sent with no signal is kept on the phone and sent when the
 *   signal returns. Bookings, payments and anything with money or a hold are
 *   never queued: a guest must see those go through, or try again.
 * - NUXT_PWA_SELF_DESTROY=true at build is the kill switch if a release goes
 *   wrong: the module is turned off and /sw.js becomes a worker that empties
 *   its caches, unregisters and reloads open pages (server/sw-self-destroy.ts).
 *   The module's own selfDestroying option is gone in v2, so it's ours.
 */
import { siteBrand } from './layers/themes/shared/utils/siteBrand'

/** The platform's brand when the site was built (#870, D355): a new name needs a redeploy, which Railway does when a variable changes */
const brand = siteBrand()

export const pwaOff = process.env.NUXT_PWA_SELF_DESTROY === 'true'

/**
 * The only requests the worker keeps and sends later when there is no signal (D150).
 * The rule below repeats this as a literal: sw.js gets each urlPattern as text, so a
 * name from this file would be undefined there (the test checks every pattern alone)
 */
export const BACKGROUND_SYNC_PATHS = ['/api/interest', '/api/saves']

export const pwaOptions = {
  registerType: 'prompt' as const,
  disable: pwaOff,
  manifest: {
    id: '/',
    name: brand.name,
    short_name: brand.label,
    description: `${brand.tagline ? `${brand.tagline.replace(/[.!?]?$/, '.')} ` : ''}Plan and book trips at Senchi and the Volta: stays, day trips, food and boat cruises, priced in cedis.`,
    lang: 'en-GH',
    start_url: '/?source=app',
    scope: '/',
    display: 'standalone' as const,
    orientation: 'portrait' as const,
    background_color: '#ffffff',
    theme_color: '#0b7a78',
    categories: ['travel', 'lifestyle'],
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
    ],
    shortcuts: [
      { name: 'Stays', url: '/?start=stays', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] }
    ]
  },
  client: {
    // Look for a new service worker every hour while the app is open (AppUpdate also looks when it comes back to the front)
    periodicSyncForUpdates: 3600,
    // Keep Chrome's own install bar away; the footer's "Get the app" asks instead
    installPrompt: 'senchi:hide-install'
  },
  generateSW: {
    // Precache only the icons and the offline page (about 5 KB): pages and build files are cached as they're used, so installing costs a guest almost no data
    globPatterns: ['icons/*.png', 'offline.htm', 'offline.js'],
    navigateFallback: null,
    cleanupOutdatedCaches: true,
    runtimeCaching: [
      {
        // Sent with no signal: kept on the phone (IndexedDB) and sent when it returns, for a day (D150).
        // Only these two: the sign-up skips a repeat, and a save is a count. Never a booking or a payment
        urlPattern: ({ url, sameOrigin }: { url: URL, sameOrigin: boolean }) => sameOrigin && /^\/api\/(?:interest|saves)$/.test(url.pathname),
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
        // Guest pages, network first. Never the back office, sign-in, accounts, the API, or a draft preview
        urlPattern: ({ request, url, sameOrigin }: { request: Request, url: URL, sameOrigin: boolean }) => sameOrigin && request.mode === 'navigate'
          && !url.searchParams.has('preview')
          && !/^\/(?:(?:fr|es)\/)?(?:admin|host|accept-invitation|pricing|403|forgot-password|logout|reset-password|signin|signup|upgrade|api|auth|_nuxt|offline\.htm)(?:\/|$)/.test(url.pathname),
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
          && /^\/api\/(?:experiences|themes|partners|trails|fx|planner-rules)(?:\/|$)/.test(url.pathname),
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
