import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { BACKGROUND_SYNC_PATHS, pwaOptions } from '../../pwa-options'

/** What the service worker keeps (#33, D50): guest pages and the public catalogue only */
type Match = (o: { request: { mode?: string, method?: string }, url: URL, sameOrigin: boolean }) => boolean
const rules = pwaOptions.generateSW.runtimeCaching as Array<{ urlPattern: Match | RegExp, options: { cacheName: string } }>
const rule = (name: string) => rules.find(r => r.options.cacheName === name)!.urlPattern as Match
const nav = (path: string, sameOrigin = true) => rule('senchi-pages')({ request: { mode: 'navigate' }, url: new URL(`https://senchi.test${path}`), sameOrigin })
const api = (path: string, method = 'GET') => rule('senchi-catalogue')({ request: { method }, url: new URL(`https://senchi.test${path}`), sameOrigin: true })
const build = (path: string) => rule('senchi-build')({ request: {}, url: new URL(`https://senchi.test${path}`), sameOrigin: true })

describe('pwa-options (#33, D50)', () => {
  it('keeps guest pages for offline', () => {
    for (const p of ['/', '/stays', '/lake-day-out', '/plan/lake-day-out', '/stays/senchi-f2', '/experiences/dodi-island-cruise', '/partners/dodi-world', '/privacy', '/saved', '/saved?name=Team+day&items=p:senchi-f2']) expect(nav(p), p).toBe(true)
  })
  it('keeps a booking and a plan for 60 days in a store of their own, before the week every other page gets (#980)', () => {
    const trips = rules.findIndex(r => r.options.cacheName === 'senchi-trips')
    expect(trips).toBeGreaterThan(-1)
    expect(trips).toBeLessThan(rules.findIndex(r => r.options.cacheName === 'senchi-pages'))
    expect((rules[trips] as unknown as { options: { expiration: { maxAgeSeconds: number } } }).options.expiration.maxAgeSeconds).toBe(60 * 24 * 3600)
    const kept = (path: string, mode = 'navigate') => rule('senchi-trips')({ request: { mode }, url: new URL(`https://senchi.test${path}`), sameOrigin: true })
    expect([kept('/booking/SNCH-7KQ2MD?token=x'), kept('/plan/lake-day-out'), kept('/api/bookings/SNCH-7KQ2MD'), kept('/lake-day-out'), kept('/booking/SNCH-7KQ2MD', 'cors')]).toEqual([true, true, false, false, false])
    // The page the app starts on is on the phone from the first visit
    expect(pwaOptions.generateSW.globPatterns).toEqual(expect.arrayContaining(['open.htm', 'open.js']))
  })
  it('never keeps the back office, sign-in, accounts, the API or a draft preview', () => {
    for (const p of ['/admin', '/admin/senchi/catalogue', '/host/senchi', '/signin', '/signup', '/logout', '/forgot-password', '/reset-password', '/accept-invitation', '/pricing', '/upgrade', '/403', '/api/auth/session', '/experiences/x?preview=1']) expect(nav(p), p).toBe(false)
    expect(nav('/', false)).toBe(false)
  })
  it('keeps the public catalogue but never prices, plans or anything signed in', () => {
    for (const p of ['/api/experiences', '/api/experiences/dodi-island-cruise', '/api/themes', '/api/themes/lake-day-out', '/api/partners/dodi-world', '/api/fx', '/api/planner-rules']) expect(api(p), p).toBe(true)
    for (const p of ['/api/stays', '/api/stays/suggest', '/api/plan/quote', '/api/admin/organizations', '/api/auth/get-session', '/api/org/profile', '/api/payments/events', '/api/experiences/x?preview=1', '/api/experiencesx']) expect(api(p), p).toBe(false)
    expect(api('/api/experiences', 'POST')).toBe(false)
  })
  it('keeps hashed build files but always asks the network for the new-version check', () => {
    expect(build('/_nuxt/entry.abc123.js')).toBe(true)
    expect(build('/_nuxt/builds/latest.json')).toBe(false)
    expect(build('/_nuxt/builds/meta/1234.json')).toBe(false)
  })
  it('waits for the guest to tap Refresh, and has the kill switch off by default', () => {
    expect(pwaOptions.registerType).toBe('prompt')
    expect(pwaOptions.disable).toBe(false)
    expect(pwaOptions.manifest.icons.some(i => i.purpose === 'maskable')).toBe(true)
  })

  it('keeps a sign-up or a save sent with no signal and sends it later, for a day (D150)', () => {
    const sync = rules.find(r => (r as { options: { backgroundSync?: unknown } }).options.backgroundSync) as unknown as { urlPattern: Match, method: string, handler: string, options: { backgroundSync: { name: string, options: { maxRetentionTime: number } } } }
    expect(sync.method).toBe('POST')
    expect(sync.handler).toBe('NetworkOnly')
    expect(sync.options.backgroundSync).toEqual({ name: 'senchi-sends', options: { maxRetentionTime: 1440 } })
    const queued = (path: string, sameOrigin = true) => sync.urlPattern({ request: { method: 'POST' }, url: new URL(`https://senchi.test${path}`), sameOrigin })
    expect(queued('/api/interest')).toBe(true)
    expect(queued('/api/saves')).toBe(true)
    expect(queued('/api/guide/tell')).toBe(true)
    expect(queued('/api/interest', false)).toBe(false)
  })
  it('never queues a booking, a payment, a quote, reminders or anything signed in: the guest sees those go through or tries again', () => {
    expect(BACKGROUND_SYNC_PATHS).toEqual(['/api/interest', '/api/guide/tell', '/api/saves'])
    for (const p of BACKGROUND_SYNC_PATHS) expect(rules.find(r => (r as { options: { backgroundSync?: unknown } }).options.backgroundSync)!.urlPattern as Match)
      .toSatisfy((m: Match) => m({ request: { method: 'POST' }, url: new URL(`https://senchi.test${p}`), sameOrigin: true }))
    const sync = rules.find(r => (r as { options: { backgroundSync?: unknown } }).options.backgroundSync)!.urlPattern as Match
    for (const p of ['/api/bookings', '/api/bookings/SNCH-7KQ2MD/pay', '/api/bookings/SNCH-7KQ2MD/push', '/api/plan/quote', '/api/payments/initialize', '/api/auth/sign-in/email', '/api/interest/x', '/api/guide', '/api/guide/tell/x', '/api/savesx']) {
      expect(sync({ request: { method: 'POST' }, url: new URL(`https://senchi.test${p}`), sameOrigin: true }), p).toBe(false)
    }
  })
  it('leaves reminders to their own worker at /push/, where no page lives (#246)', () => {
    // The app's worker has no push code: no rule's source names push or notifications
    for (const r of rules) expect(String(r.urlPattern)).not.toMatch(/push|notification/i)
    expect(Object.keys(pwaOptions.generateSW)).not.toContain('importScripts')
  })

  it('every urlPattern works on its own: the worker gets only its source text, so nothing from this file is in scope (#246)', () => {
    // generateSW writes each function into sw.js as text; a constant it names is undefined there
    for (const r of rules) {
      if (typeof r.urlPattern !== 'function') continue
      const alone = new Function(`return (${r.urlPattern.toString()})`)() as Match
      expect(() => alone({ request: { mode: 'navigate', method: 'POST' }, url: new URL('https://senchi.test/api/interest'), sameOrigin: true }), r.urlPattern.toString().slice(0, 60)).not.toThrow()
    }
  })

  it('shows the offline page for a guest page that was never opened, and keeps that page itself (#235, D185)', () => {
    const pages = rules.find(r => r.options.cacheName === 'senchi-pages') as unknown as { options: { precacheFallback?: { fallbackURL: string } } }
    expect(pages.options.precacheFallback).toEqual({ fallbackURL: '/offline.htm' })
    // Precached with the icons, so it is on the phone from the first visit
    expect(pwaOptions.generateSW.globPatterns).toEqual(expect.arrayContaining(['offline.htm', 'offline.js']))
    // Never .html: @vite-pwa/nuxt strips that from every precached URL, so the worker would ask for /offline and its install would fail on a 404
    expect(pages.options.precacheFallback!.fallbackURL).not.toMatch(/\.html$/)
    // The fallback is not itself kept as a guest page
    expect(nav('/offline.htm')).toBe(false)
    expect(nav('/offline.htm?x=1')).toBe(false)
    // Only page rules have one: a build file or an API reply that fails is just a failure. NetworkOnly is the family view (#1383)
    for (const r of rules.filter(r => !['senchi-pages', 'senchi-trails', 'senchi-trips', 'senchi-gates'].includes(r.options.cacheName) && !((r as { handler?: string }).handler === 'NetworkOnly' && (r.urlPattern as Match)({ request: { mode: 'navigate' }, url: new URL('https://senchi.test/live/x'), sameOrigin: true })))) expect((r.options as { precacheFallback?: unknown }).precacheFallback).toBeUndefined()
  })
  it('the offline page is plain files that need only themselves: no framework, one same-origin script, names written as text (#235)', () => {
    const html = readFileSync(resolve(__dirname, '../../public/offline.htm'), 'utf8')
    const js = readFileSync(resolve(__dirname, '../../public/offline.js'), 'utf8')
    expect([...html.matchAll(/<script[^>]*>/g)].map(m => m[0])).toEqual(['<script src="/offline.js" defer>'])
    expect(html).not.toMatch(/<link[^>]+stylesheet|https?:\/\//)
    expect(html).toMatch(/No signal right now\./)
    expect(html).toMatch(/Here's what's saved on your phone\./)
    expect(html).toMatch(/id="again"/)
    expect(html).toMatch(/noindex/)
    // Plan names and page titles come from the phone's storage: never put them in as HTML, never fetch, never eval
    expect(js).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function|fetch\(|XMLHttpRequest/)
    expect(js).toMatch(/senchi-planner/)
    expect(js).toMatch(/senchi-pages/)
  })
})
