// @vitest-environment node
/**
 * What guests are given goes the moment it changes: an occasion's page, the
 * list and the records. #880 changed the key the route keeps its page under
 * and not the one clearing it (#898); and a page being made while it cleared
 * put the old one back (#906). Run on Nitro's own cache code.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { build } from 'esbuild'
import { afterEach, expect, it, vi } from 'vitest'
import { clearPublicCaches, publicVersion } from '../../../layers/catalogue/server/utils/publicCache'
import { THEME_PAGE } from '../../../layers/themes/server/utils/themeCache'

const root = join(__dirname, '../../..')
const read = (file: string) => readFileSync(join(root, file), 'utf8')

afterEach(() => vi.unstubAllGlobals())

/** Nitro's defineCachedFunction as it ships, with a plain map for its storage. The list's cached handler is the same code around the same key */
async function nitroCache() {
  const store = new Map<string, unknown>()
  // unstorage writes every key with colons, and none in front
  const at = (k: string) => k.replaceAll('/', ':').replace(/^:+/, '')
  const useStorage = () => ({ getItem: async (k: string) => store.get(at(k)) ?? null, setItem: async (k: string, v: unknown) => { store.set(at(k), structuredClone(v)) }, getKeys: async (base: string) => [...store.keys()].filter(k => k.startsWith(base)), removeItem: async (k: string) => { store.delete(k) } })
  vi.stubGlobal('useStorage', useStorage)
  vi.stubGlobal('__useStorage', useStorage)
  const out = await build({
    entryPoints: [join(root, 'node_modules/nitropack/dist/runtime/internal/cache.mjs')],
    bundle: true, write: false, format: 'iife', globalName: 'nitro', platform: 'node',
    plugins: [{ name: 'stand-ins', setup(b) {
      b.onLoad({ filter: /internal[\\/](storage|app)\.mjs$/ }, a => ({ contents: a.path.endsWith('storage.mjs') ? 'export const useStorage = () => globalThis.__useStorage()' : 'export const useNitroApp = () => ({ captureError(e) { throw e } })' }))
    } }]
  })
  const nitro = new Function('require', `${out.outputFiles[0]!.text}; return nitro`)((m: string) => process.getBuiltinModule(m)) as { defineCachedFunction: <T>(fn: (slug: string) => Promise<T>, o: object) => (slug: string) => Promise<T> }
  return { store, ...nitro }
}
const settle = () => new Promise(r => setTimeout(r, 0))

it('a page being made while an occasion is published doesn\'t put the old one back (#906)', async () => {
  const { defineCachedFunction } = await nitroCache()
  let words = 'old'
  let go = () => {}
  let held: Promise<void> | null = new Promise((r) => { go = r })
  const page = defineCachedFunction(async () => {
    const read = words
    await held
    return read
  }, THEME_PAGE)
  // A guest's visit reads the occasion, and is still making the page when it is published
  const visit = page('lake-day-out')
  await settle()
  words = 'new'
  await clearPublicCaches()
  const during = page('lake-day-out')
  held = null
  go()
  expect(await visit).toBe('old')
  await settle()
  expect(await during, 'a visit just after doesn\'t wait for the old one').toBe('new')
  expect(await page('lake-day-out'), 'nor is the old one kept').toBe('new')
})

it('a clear takes away every page, list and record kept, whichever number it is under, and nothing else', async () => {
  const { store, defineCachedFunction } = await nitroCache()
  await defineCachedFunction(async () => 'page', THEME_PAGE)('wellness')
  await settle()
  expect([...store.keys()]).toEqual([`cache:nitro:functions:${THEME_PAGE.name}:slug-wellness.${publicVersion()}.json`])
  for (const k of ['cache:nitro:functions:geo-records:v0.json', 'cache:nitro:handlers:themes-list:v0.json', 'cache:nitro:functions:fx-rates:x.json']) store.set(k, {})
  await clearPublicCaches()
  expect([...store.keys()]).toEqual(['cache:nitro:functions:fx-rates:x.json'])
})

it('everything a clear takes away is kept under the number it raises', () => {
  expect(read('layers/themes/server/api/themes/[slug].get.ts')).toMatch(/defineCachedFunction\([\s\S]*?\n\}, THEME_PAGE\)/)
  expect(THEME_PAGE.getKey('lake-day-out')).toContain(publicVersion())
  expect(read('layers/themes/server/api/themes/index.get.ts')).toMatch(/name: 'themes-list',[^}]*getKey: publicVersion/)
  expect(read('layers/catalogue/server/utils/geoRecords.ts')).toMatch(/name: 'geo-records',[^}]*getKey: publicVersion/)
  expect(read('layers/themes/server/api/admin/themes/[slug]/publish.post.ts')).toContain('await clearPublicCaches()')
})

it('no address a visitor types is an Object property name in Nitro\'s calls in flight (#880)', () => {
  for (const slug of ['constructor', 'toString', '__proto__']) expect(THEME_PAGE.getKey(slug) in {}, slug).toBe(false)
})
