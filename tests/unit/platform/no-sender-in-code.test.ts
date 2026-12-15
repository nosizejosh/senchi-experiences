import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * The sender, the seller and the links come from settings, never from code
 * (#41, D101): until the brand and domain are settled they live in
 * NUXT_APP_NOTIFY_EMAIL, NUXT_APP_NAME, NUXT_PUBLIC_SELLER_NAME and
 * NUXT_APP_URL. This fails if server code (or code it shares) writes an
 * email address or one of our own hosts into a file.
 */
const root = resolve(__dirname, '../../..')
const dirs = ['server', ...readdirSync(join(root, 'layers')).flatMap(l => [`layers/${l}/server`, `layers/${l}/shared`])]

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
// Our own hosts, now and once the domain is settled: none belongs in code
const OUR_HOSTS = /https?:\/\/[a-z0-9.-]*(senchi|82brands|\.up\.railway\.app)[a-z0-9.-]*/i

describe('no sender, seller or domain written into code (#41, D101)', () => {
  const all = dirs.flatMap(files)
  it('finds the server code to check', () => {
    expect(all.length).toBeGreaterThan(100)
    expect(all).toContain('layers/booking/server/utils/receipts.ts')
  })
  it('no email address in server code', () => {
    const found = all.flatMap(f => [...readFileSync(join(root, f), 'utf8').matchAll(/[\w.%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/gi)]
      .map(m => m[0]).filter(a => !EXAMPLE.test(a)).map(a => `${relative(root, join(root, f))}: ${a}`))
    expect(found).toEqual([])
  })
  it('no link to our own site in server code', () => {
    const found = all.flatMap(f => [...readFileSync(join(root, f), 'utf8').matchAll(new RegExp(OUR_HOSTS, 'gi'))].map(m => `${f}: ${m[0]}`))
    expect(found).toEqual([])
  })
  it('the receipt reads its sender, seller and link from settings', () => {
    const src = readFileSync(join(root, 'layers/booking/server/utils/receipts.ts'), 'utf8')
    for (const key of ['appNotifyEmail', 'appName', 'NUXT_PUBLIC_SELLER_NAME', 'baseURL']) expect(src).toContain(key)
  })
})
