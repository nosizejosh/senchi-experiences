import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { format } from 'node:util'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { pwaOptions } from '../../../pwa-options'
import { cspReportLine } from '../../../server/utils/csp'
import { KEYED_PATHS, NOT_KEYS, maskPath, maskRequestError } from '../../../server/utils/keyedPaths'

/**
 * A link that is a key never reaches the server's log (#1383). Every page and
 * route with a key-shaped part in its address is masked, or on the short list
 * that says why it opens nothing.
 */
const root = join(__dirname, '../../..')
const KEY = 'K3y_mark-0123456789.abc'
const KEY_SHAPED = /token|key|code|secret|invite/i

const layers = readdirSync(join(root, 'layers'))
const under = (dir: string): string[] => existsSync(join(root, dir))
  ? (readdirSync(join(root, dir), { recursive: true }) as string[]).map(f => f.replace(/\\/g, '/')).map(f => `${dir}/${f}`)
  : []

/** Every page's and route's address, as its file says it, or as the page says for itself */
const routes = [
  ...['app/pages', ...layers.map(l => `layers/${l}/app/pages`)].flatMap(dir => under(dir).filter(f => f.endsWith('.vue')).map((file) => {
    const own = /definePageMeta\(\{[^}]*?\bpath: '([^']+)'/.exec(readFileSync(join(root, file), 'utf8'))?.[1]
    return { file, path: own ? own.replace(/:(\w+)\??/g, '[$1]') : `/${file.slice(dir.length + 1, -'.vue'.length)}` }
  })),
  ...['server', ...layers.map(l => `layers/${l}/server`)].flatMap(base => ['api', 'routes'].flatMap(kind => under(`${base}/${kind}`).filter(f => f.endsWith('.ts')).map(file => ({
    file,
    path: `${kind === 'api' ? '/api' : ''}/${file.slice(`${base}/${kind}/`.length).replace(/(?:\.(?:get|post|put|patch|delete))?\.ts$/, '')}`
  }))))
].map(r => ({ ...r, path: r.path.replace(/(?<=.)\/index$|(?<=\/)index$/, '') }))

const params = (path: string) => [...path.matchAll(/\[{1,2}(?:\.\.\.)?(\w+)\]{1,2}/g)].map(m => m[1]!)
/** The address with KEY where the key would be, and x for every other part that changes */
const sample = (path: string) => path.replace(/\[{1,2}(?:\.\.\.)?(\w+)\]{1,2}/g, (_, name: string) => KEY_SHAPED.test(name) ? KEY : 'x')
/** Whether a list's address begins this one: `*` for one part that changes and isn't key-shaped, any other part as written */
const begins = (listed: string, path: string) => {
  const parts = path.split('/')
  return listed.split('/').every((p, i) => p === '*' ? params(parts[i] ?? '').some(n => !KEY_SHAPED.test(n)) : p === parts[i])
}
/** On NOT_KEYS: its start is listed, and every key-shaped part is one the line names */
const excused = (path: string) => NOT_KEYS.some(n => begins(n.start, path) && !params(path.split('/').slice(n.start.split('/').length).join('/')).some(p => KEY_SHAPED.test(p)))
/** A KEYED_PATHS line, `*` for its key or any other part that changes, against a route */
const opens = (listed: string, path: string) => {
  const parts = path.split('/')
  return listed.split('/').every((p, i) => p === '*' ? /^\[.*\]$/.test(parts[i] ?? '') : p === parts[i])
}

const keyed = routes.filter(r => params(r.path).some(p => KEY_SHAPED.test(p)))

describe('a key in an address (#1383)', () => {
  it('is read from every page and route', () => {
    expect(routes.length).toBeGreaterThan(400)
    expect(keyed.map(r => r.path)).toEqual(expect.arrayContaining(['/gift/[token]', '/api/calendar/[key]', '/g/[code]/memories', '/sign/copy/[token]']))
  })

  it('is masked, or its page or route is on the short list with why', () => {
    const open = keyed.filter(r => !excused(r.path) && maskPath(sample(r.path)).includes(KEY))
    expect(open.map(r => r.file)).toEqual([])
  })

  it('excuses the part a line names, not whatever is filed under it', () => {
    for (const p of ['/booking/[code]', '/api/bookings/[code]/pay', '/admin/[tenant_slug]/bookings/[code]']) expect(excused(p), p).toBe(true)
    for (const p of ['/api/bookings/[token]', '/api/bookings/[code]/share/[token]', '/booking/[code]/invite/[secret]', '/in/[code]/guest/[token]', '/api/host/[slug]/bookings/[code]/link/[key]']) expect(excused(p), p).toBe(false)
  })

  it('masks only a part that changes: a route written out keeps its name', () => {
    const lost = routes.filter(r => maskPath(sample(r.path)).split('/').some((part, i) => part === '…' && !r.path.split('/')[i]?.startsWith('[')))
    expect(lost.map(r => r.path)).toEqual([])
  })

  it('has no line in either list that matches nothing', () => {
    for (const n of NOT_KEYS) {
      expect(keyed.some(r => begins(n.start, r.path)), n.start).toBe(true)
      expect(n.why.length, n.start).toBeGreaterThan(10)
    }
    // Better-Auth's own route is a catch-all, so its link is read from the list alone
    expect(existsSync(join(root, 'server/api/auth/[...all].ts'))).toBe(true)
    for (const k of KEYED_PATHS.filter(k => !k.path.startsWith('/api/auth/'))) expect(routes.some(r => opens(k.path, r.path)), k.path).toBe(true)
  })

  it('keeps what comes after the key, and reads the address as the router does', () => {
    expect(maskPath(`/api/agreement/${KEY}/code`)).toBe('/api/agreement/…/code')
    expect(maskPath(`/sign/copy/${KEY}`)).toBe('/sign/copy/…')
    expect(maskPath(`/g/${KEY}/memories`)).toBe('/g/…/memories')
    expect(maskPath(`/gift/${KEY}/_payload.json`)).toBe('/gift/…/_payload.json')
    for (const p of [`/GIFT/${KEY}`, `//gift//${KEY}`, `/fr/gift/${KEY}`, `/api/gift/${KEY}/`]) expect(maskPath(p), p).not.toContain(KEY)
    // A request line naming the whole address
    expect(maskPath(`http://x.test/c/${KEY}`)).toBe('http://x.test/c/…')
    // Nothing else is touched
    for (const p of ['/', '/stays/near/accra', '/booking/SNCH-9', '/api/partner/x/gate/landmark', '/api/host/x/products/y/gate/ask', '/partners/t']) expect(maskPath(p), p).toBe(p)
  })
})

describe('the server\'s log', () => {
  let handler: (e: unknown) => Promise<void>
  beforeAll(async () => {
    vi.stubGlobal('defineEventHandler', (h: unknown) => h)
    handler = (await import('../../../server/middleware/0.common')).default as unknown as typeof handler
  })
  afterAll(() => vi.unstubAllGlobals())

  /** The access log's own line for one request */
  async function line(url: string, method = 'GET', statusCode = 200) {
    const out: string[] = []
    const spy = vi.spyOn(console, 'log').mockImplementation((l: string) => { out.push(l) })
    let finish = () => {}
    await handler({ node: { req: { url, method }, res: { statusCode, on: (_: string, f: () => void) => { finish = f } } } })
    finish()
    spy.mockRestore()
    return out[0]!
  }

  it('writes none of the keys', async () => {
    for (const p of ['/gift/', '/api/gift/', '/live/', '/t/', '/m/', '/api/calendar/', '/g/', '/s/', '/api/groups/', '/api/memories/', '/accept-invitation/', '/api/org/invitations/', '/api/auth/reset-password/', '/api/admin/founding-codes/', ...KEYED_PATHS.map(k => `${k.path.split('*')[0]}`)]) {
      const l = await line(`${p}${KEY}?token=q`)
      expect(l, p).not.toContain(KEY)
      expect(l, p).toContain(`${p}… 200`)
    }
  })

  it('a clip shared in a hunt leaves no line: it would say when (#1337); a refusal does', async () => {
    expect(await line(`/api/hunts/${KEY}/clip`, 'POST', 204)).toBeUndefined()
    expect(await line(`/api/hunts/${KEY}/clip`, 'POST', 429)).toContain('/clip 429')
    expect(await line(`/api/hunts/${KEY}/act`, 'POST', 200)).toContain(' 200 ')
  })

  it('the offline page drops a family view kept before, and lists it no more', async () => {
    const gone: string[] = []
    const listed: string[] = []
    const el = () => ({ addEventListener: () => {}, appendChild: (c: { href?: string }) => { if (c.href) listed.push(c.href) }, hidden: false })
    const kept = ['https://x.test/live/k3y', 'https://x.test/fr/live/k3y', 'https://x.test/t/abc'].map(url => ({ url }))
    const caches = { open: async (name: string) => ({
      keys: async () => name === 'senchi-pages' ? kept : [],
      match: async () => ({ headers: { get: () => null } }),
      delete: async (r: { url: string }) => { gone.push(new URL(r.url).pathname) }
    }) }
    const run = new Function('document', 'window', 'caches', 'location', 'DOMParser', readFileSync(join(root, 'public/offline.js'), 'utf8'))
    run({ getElementById: el, createElement: el }, { caches }, caches, { origin: 'https://x.test' }, class { parseFromString = () => ({ title: 'A page' }) })
    await vi.waitFor(() => expect(listed).toContain('/t/abc'))
    expect(listed).toEqual(['/t/abc'])
    expect(gone).toEqual(['/live/k3y', '/fr/live/k3y'])
  })

  it('nor does the line for a request that failed, in its address or under it', async () => {
    const said: string[] = []
    const spy = vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => { said.push(format(...a)) })
    vi.stubGlobal('defineNitroPlugin', (f: () => void) => f)
    const plugin = (await import('../../../server/plugins/log-keys')).default as unknown as () => void
    plugin()
    // Nitro's own words for it: the address with its query, then the error
    console.error(`[request error] [fatal] [GET] https://x.test/gift/${KEY}?utm=1\n`, new Error(`[GET] "/api/gift/${KEY}": 500`))
    console.error(`[request error] [unhandled] [GET] https://x.test/booking/SNCH-9?token=${KEY}\n`, new Error(`Failed query\nparams: ${KEY},1`))
    console.error('another line', KEY)
    spy.mockRestore()
    expect(said[0]).not.toContain(KEY)
    expect(said[0]).toContain('[GET] https://x.test/gift/…\n')
    expect(said[0]).toContain('"/api/gift/…": 500')
    expect(said[1]).not.toContain(KEY)
    expect(said[1]).toContain('https://x.test/booking/SNCH-9\n')
    expect(said[2]).toBe(`another line ${KEY}`)
    expect(maskRequestError('[request error] [GET] http://[ \n x')).toContain('[GET] …')
  })

  it('nor do the policy\'s lines', () => {
    const said = cspReportLine({ 'csp-report': { 'document-uri': `https://x.test/gift/${KEY}`, 'effective-directive': 'img-src', 'blocked-uri': 'inline' } })
    expect(said).toBe('[csp] img-src blocked=inline page=/gift/…')
    expect(readFileSync(join(root, 'server/plugins/zz.csp.ts'), 'utf8')).toMatch(/\[csp\] \$\{maskPath\(/)
  })
})

describe('what the guest worker keeps', () => {
  type Rule = { urlPattern: RegExp | ((o: unknown) => boolean), method?: string, handler: string, options: { precacheFallback?: unknown } }
  const rules = pwaOptions.generateSW.runtimeCaching as unknown as Rule[]
  const rulesFor = (path: string, mode: string) => {
    const url = new URL(path, 'https://x.test')
    return rules.filter(r => !r.method && (r.urlPattern instanceof RegExp ? r.urlPattern.test(url.href) : r.urlPattern({ url, sameOrigin: true, request: { mode, method: 'GET' } })))
  }
  // NetworkOnly asks the server every time and stores nothing
  const kept = (path: string, mode: string) => rulesFor(path, mode).some(r => r.handler !== 'NetworkOnly')

  it('is said for each keyed page, and pwa-options.ts does as it says', () => {
    for (const k of KEYED_PATHS.filter(k => !k.path.startsWith('/api/'))) {
      expect(k.kept, `say whether the worker may keep ${k.path}`).toBeDefined()
      expect(kept(k.path.replace('*', KEY), 'navigate'), k.path).toBe(!!k.kept)
    }
  })
  it('shows the offline page for a family view with no signal, and still keeps nothing', () => {
    for (const p of [`/live/${KEY}`, `/fr/live/${KEY}`]) expect(rulesFor(p, 'navigate').map(r => [r.handler, r.options.precacheFallback]), p).toEqual([['NetworkOnly', { fallbackURL: '/offline.htm' }]])
  })
  it('is never an answer of a keyed route', () => {
    for (const k of KEYED_PATHS.filter(k => k.path.startsWith('/api/'))) {
      for (const mode of ['navigate', 'cors']) expect(kept(k.path.replace('*', KEY), mode), k.path).toBe(false)
    }
  })
})
