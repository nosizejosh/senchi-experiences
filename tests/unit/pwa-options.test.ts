import { describe, expect, it } from 'vitest'
import { pwaOptions } from '../../pwa-options'

/** What the service worker keeps (#33, D50): guest pages and the public catalogue only */
type Match = (o: { request: { mode?: string, method?: string }, url: URL, sameOrigin: boolean }) => boolean
const rules = pwaOptions.generateSW.runtimeCaching as Array<{ urlPattern: Match | RegExp, options: { cacheName: string } }>
const rule = (name: string) => rules.find(r => r.options.cacheName === name)!.urlPattern as Match
const nav = (path: string, sameOrigin = true) => rule('senchi-pages')({ request: { mode: 'navigate' }, url: new URL(`https://senchi.test${path}`), sameOrigin })
const api = (path: string, method = 'GET') => rule('senchi-catalogue')({ request: { method }, url: new URL(`https://senchi.test${path}`), sameOrigin: true })
const build = (path: string) => rule('senchi-build')({ request: {}, url: new URL(`https://senchi.test${path}`), sameOrigin: true })

describe('pwa-options (#33, D50)', () => {
  it('keeps guest pages for offline', () => {
    for (const p of ['/', '/?start=stays', '/lake-day-out', '/plan/lake-day-out', '/stays/senchi-f2', '/experiences/dodi-island-cruise', '/partners/dodi-world', '/privacy', '/saved', '/saved?name=Team+day&items=p:senchi-f2', '/fr/plan/lake-day-out']) expect(nav(p), p).toBe(true)
  })
  it('never keeps the back office, sign-in, accounts, the API or a draft preview', () => {
    for (const p of ['/admin', '/admin/senchi/catalogue', '/fr/admin/senchi', '/signin', '/signup', '/logout', '/forgot-password', '/reset-password', '/accept-invitation', '/pricing', '/upgrade', '/403', '/api/auth/session', '/experiences/x?preview=1']) expect(nav(p), p).toBe(false)
    expect(nav('/', false)).toBe(false)
  })
  it('keeps the public catalogue but never prices, plans or anything signed in', () => {
    for (const p of ['/api/experiences', '/api/experiences/dodi-island-cruise', '/api/themes', '/api/themes/lake-day-out', '/api/partners/dodi-world', '/api/fx']) expect(api(p), p).toBe(true)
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
})
