/**
 * The guest app's manifest (#33, #980, D389), one object for two files:
 *
 * - `/manifest.webmanifest`, made with the build (pwa-options.ts): the app
 *   starts at /open.htm, a small page kept on the phone that goes to the trip
 *   or the plan the guest put on the home screen (public/open.js).
 * - `/page.webmanifest`, for Apple's browsers on a booking and the planner:
 *   the same without a start address, so the icon opens the page it was added
 *   from. An iPhone's home-screen app shares nothing with Safari, so it can't
 *   be told any other way.
 *
 * A booking's link never goes in either: Chrome on Android sends the start
 * address to Google when it makes the app (docs/code/28-guest-app.md).
 */
import { siteBrand } from './siteBrand'

export const APP_START = '/open.htm'

export function appManifest(brand = siteBrand()) {
  return {
    id: '/',
    name: brand.name,
    short_name: brand.label,
    description: `${brand.tagline ? `${brand.tagline.replace(/[.!?]?$/, '.')} ` : ''}Plan and book trips at Senchi and the Volta: stays, day trips, food and boat cruises, priced in cedis.`,
    lang: 'en-GH',
    start_url: APP_START,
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
    ],
    // Its own app, so Chrome on Android can say whether it is still on the phone (getInstalledRelatedApps)
    related_applications: [{ platform: 'webapp', url: '/manifest.webmanifest' }],
    prefer_related_applications: false
  }
}

/** The manifest with no start address: a browser then takes the page's own */
export function pageManifest(brand = siteBrand()) {
  // Without the line: it is read on a booking's page, which may be a funeral's (D420)
  const { start_url: _start, related_applications: _related, ...rest } = appManifest({ ...brand, tagline: '' })
  return rest
}

/**
 * Browsers whose home-screen app keeps its own storage: every one on iPhone and iPad (an iPad says it is a Mac), and Safari on a Mac.
 * Only these get `/page.webmanifest`
 */
export const appStartsEmpty = (ua: string): boolean => /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && /Version\/[\d.]+.*Safari\//.test(ua) && !/Chrome|Chromium|Edg/.test(ua))
