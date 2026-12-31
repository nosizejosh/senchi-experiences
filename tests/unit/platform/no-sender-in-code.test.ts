import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * The sender, the seller and the links come from settings, never from code
 * (#41, D101): until the brand and domain are settled they live in
 * NUXT_APP_NOTIFY_EMAIL, NUXT_PUBLIC_BRAND_NAME, NUXT_PUBLIC_SELLER_NAME and
 * NUXT_APP_URL. This fails if server code (or code it shares) writes an
 * email address or one of our own hosts into a file.
 */
const root = resolve(__dirname, '../../..')
const layers = readdirSync(join(root, 'layers'))
const dirs = ['server', ...layers.flatMap(l => [`layers/${l}/server`, `layers/${l}/shared`])]
// Where settings' defaults would live
const configs = ['nuxt.config.ts', ...layers.map(l => `layers/${l}/nuxt.config.ts`)].filter(f => { try { return statSync(join(root, f)).isFile() } catch { return false } })

function files(dir: string): string[] {
  let out: string[] = []
  let names: string[]
  try { names = readdirSync(join(root, dir)) }
  catch { return out }
  for (const n of names) {
    const p = join(dir, n)
    const st = statSync(join(root, p))
    if (st.isDirectory()) out = out.concat(files(p))
    else if (/\.(ts|mjs|js|vue)$/.test(n)) out.push(p)
  }
  return out
}

// Addresses that can never be a real sender: documentation examples
const EXAMPLE = /@(example\.(com|org|net|test)|[a-z0-9.-]+\.test|b\.c)$/i
// Other people's services the code may name. Anything else is ours (our domain isn't settled, #40) and belongs in settings
const THIRD_PARTY = new Set(['api.paystack.co', 'api.flutterwave.com', 'api.sandbox.pawapay.io', 'api.pawapay.io', 'docs.pawapay.io', 'sms.arkesel.com', 'graph.facebook.com',
  'api.github.com', 'github.com', 'open.er-api.com', 'api.met.no', 'api.anthropic.com', 'api.openai.com', 'generativelanguage.googleapis.com', 's3.amazonaws.com', 'ipx.nuxt.com', 'i.pravatar.cc', 'schema.org', 'www.sitemaps.org', 'wa.me',
  'nuxt.com', 'www.google.com', 'maps.apple.com', 'www.w3.org', 'zoom.us', 'www.better-auth.com', 'www.cloudflare.com', 'api.mapbox.com', 'placesgh.dev', 'api.placesgh.dev', 'opendatacommons.org', 'docs.mapbox.com', 'places.googleapis.com', 'routes.googleapis.com', 'maps.googleapis.com', 'developers.google.com', 'api.geoapify.com', 'apidocs.geoapify.com', 'project-osrm.org', 'localhost', '127.0.0.1', 'staging.example.com', 'example.com'])

describe('no sender, seller or domain written into code (#41, D101)', () => {
  const all = [...dirs.flatMap(files), ...configs]
  it('finds the server code and config to check', () => {
    expect(all.length).toBeGreaterThan(100)
    expect(all).toContain('layers/booking/server/utils/receipts.ts')
    expect(all).toContain('nuxt.config.ts')
  })
  it('no email address in server code or config', () => {
    const found = all.flatMap(f => [...readFileSync(join(root, f), 'utf8').matchAll(/[\w.%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/gi)]
      .map(m => m[0]).filter(a => !EXAMPLE.test(a)).map(a => `${relative(root, join(root, f))}: ${a}`))
    expect(found).toEqual([])
  })
  it('no seller name or fallback for it in code, pages or config (#389)', () => {
    // The seller comes from NUXT_PUBLIC_SELLER_NAME alone: no name of ours written into a file, and no `|| 'something'` after the variable
    const everything = [...all, ...['app', 'layers'].flatMap(files).filter(f => /(^|\/)app\//.test(f) || f.startsWith('app/'))]
    expect(everything).toContain('layers/themes/app/layouts/guest.vue')
    expect(everything).toContain('app/pages/privacy.vue')
    const found = [...new Set(everything)].flatMap(f => readFileSync(join(root, f), 'utf8').split('\n')
      .filter(l => /82Brands,\s*Accra/i.test(l) || /(SELLER_NAME|sellerName)[^\n]*(\|\||\?\?)\s*['"`][^'"`]/i.test(l)).map(l => `${f}: ${l.trim().slice(0, 90)}`))
    expect(found).toEqual([])
  })
  it('no link to any host but a known third party\'s, so our own domain is never in code', () => {
    const found = all.flatMap(f => [...readFileSync(join(root, f), 'utf8').matchAll(/https?:\/\/([a-z0-9.-]+)/gi)]
      .map(m => m[1]!.toLowerCase()).filter(h => !THIRD_PARTY.has(h)).map(h => `${f}: ${h}`))
    expect(found).toEqual([])
  })
})
