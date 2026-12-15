/**
 * Content security policy (D109, #51): what the policy allows, the inline
 * script hashes it is built from, and the report log line.
 */
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildCsp, cspHeader, cspMode, cspReportLine, inlineScriptHashes } from '../../../server/utils/csp'

const sha = (s: string) => `'sha256-${createHash('sha256').update(s, 'utf8').digest('base64')}'`
const page = `<html><head>
<script type="importmap">{"imports":{"#entry":"/_nuxt/a.js"}}</script>
<script>window.__NUXT__={};window.__NUXT__.config={public:{}}</script>
<script type="module" src="/_nuxt/a.js" crossorigin></script>
<script type="application/ld+json">{"@type":"Organization"}</script>
</head><body><script type="application/json" id="__NUXT_DATA__">[1]</script>
<script data-hid="vite-pwa-install-prompt">window.x=1</script>
<script>window.__NUXT__={};window.__NUXT__.config={public:{}}</script></body></html>`

describe('content security policy (D109)', () => {
  it('hashes each inline script the browser runs, once, and skips src and data scripts', () => {
    expect(inlineScriptHashes(page)).toEqual([
      sha('{"imports":{"#entry":"/_nuxt/a.js"}}'),
      sha('window.__NUXT__={};window.__NUXT__.config={public:{}}'),
      sha('window.x=1')
    ])
  })

  it('allows scripts only from our origin and the listed hashes: no unsafe-inline, no eval', () => {
    const csp = buildCsp(inlineScriptHashes(page))
    const script = csp.split('; ').find(d => d.startsWith('script-src '))!
    expect(script).toMatch(/^script-src 'self' 'sha256-/)
    expect(script).not.toMatch(/unsafe-inline|unsafe-eval|strict-dynamic|https:|\*/)
    expect(csp).toContain(`frame-ancestors 'none'`)
    expect(csp).toContain(`object-src 'none'`)
    expect(csp).toContain(`connect-src 'self'`)
    expect(csp).toContain(`img-src 'self' https: data: blob:`)
  })

  it('a changed inline script no longer matches its hash', () => {
    const csp = buildCsp(inlineScriptHashes(page))
    expect(csp).not.toContain(sha('window.x=2'))
  })

  it('enforces unless NUXT_CSP says report-only or off', () => {
    expect(cspMode(undefined)).toBe('enforce')
    expect(cspMode('nonsense')).toBe('enforce')
    expect(cspMode('report-only')).toBe('report-only')
    expect(cspHeader(page, 'report-only')?.name).toBe('Content-Security-Policy-Report-Only')
    expect(cspHeader(page, 'enforce')?.name).toBe('Content-Security-Policy')
    expect(cspHeader(page, 'off')).toBeNull()
  })

  it('logs a report without the query string, the full blocked URL or anything about the visitor', () => {
    const line = cspReportLine({ 'csp-report': {
      'document-uri': 'https://senchi.example/booking/SNCH-001?t=secret-token&phone=0240000000',
      'effective-directive': 'script-src-elem',
      'blocked-uri': 'https://evil.example/x.js?guest=ama@gmail.com'
    } })
    expect(line).toBe('[csp] script-src-elem blocked=https://evil.example page=/booking/SNCH-001')
    expect(cspReportLine([{ type: 'csp-violation', body: { documentURL: 'https://s.example/a?b=c', effectiveDirective: 'script-src-elem', blockedURL: 'inline' } }]))
      .toBe('[csp] script-src-elem blocked=inline page=/a')
    expect(cspReportLine({ nope: 1 })).toBeNull()
  })
})

describe('nothing in the browser needs eval (D109)', () => {
  const root = join(__dirname, '../../..')
  const files: string[] = []
  const walk = (dir: string) => {
    let names: string[]
    try { names = readdirSync(dir) } catch { return }
    for (const n of names) {
      const p = join(dir, n)
      if (statSync(p).isDirectory()) walk(p)
      else if (/\.(vue|ts|js|mjs)$/.test(n)) files.push(p)
    }
  }
  walk(join(root, 'app'))
  for (const l of readdirSync(join(root, 'layers'))) walk(join(root, 'layers', l, 'app'))
  const rel = (f: string) => relative(root, f).replaceAll('\\', '/')

  it('Zod is imported only through layers/shared/app/utils/zod.ts, which turns its eval probe off', () => {
    const direct = files.filter(f => rel(f) !== 'layers/shared/app/utils/zod.ts' && /from ['"]zod(\/[^'"]*)?['"]/.test(readFileSync(f, 'utf8').replace(/(import|export) type[^\n]*/g, '')))
    expect(direct.map(rel)).toEqual([])
    expect(readFileSync(join(root, 'layers/shared/app/utils/zod.ts'), 'utf8')).toMatch(/config\(\{ jitless: true \}\)/)
  })

  it('no browser file calls eval or new Function', () => {
    const bad = files.filter(f => /\beval\(|new Function\(/.test(readFileSync(f, 'utf8'))).map(rel)
    expect(bad).toEqual([])
  })
})
