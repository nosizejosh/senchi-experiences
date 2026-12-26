/**
 * Publishing an occasion clears the copy of its page guests are given (#898):
 * #880 changed the key the route keeps it under and not the one clearing it.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { clearThemeCaches, THEME_PAGE } from '../../../layers/themes/server/utils/themeCache'

afterEach(() => vi.unstubAllGlobals())
const at = (slug: string) => `nitro:functions:${THEME_PAGE.name}:${THEME_PAGE.getKey(slug)}.json`

it('clears that occasion\'s page, the list and the records, and no other occasion\'s page', async () => {
  const other = [at('lake-day-out-late'), at('wellness'), 'nitro:functions:something:lake-day-out.json', 'nitro:handlers:else:x.json']
  const store = new Set([...other, at('lake-day-out'), 'nitro:functions:geo-records:x.json', 'nitro:handlers:themes-list:x.json'])
  vi.stubGlobal('useStorage', () => ({ getKeys: async (base: string) => [...store].filter(k => k.startsWith(base)), removeItem: async (k: string) => { store.delete(k) } }))
  await clearThemeCaches('lake-day-out')
  expect([...store]).toEqual(other)
})

it('the route keeps its page by the same name and key', () => {
  const route = readFileSync(join(__dirname, '../../../layers/themes/server/api/themes/[slug].get.ts'), 'utf8')
  expect(route).toMatch(/defineCachedFunction\([\s\S]*?\n\}, THEME_PAGE\)/)
})

it('a catalogue change clears it too, by the same name (publicCache.ts)', () => {
  const other = readFileSync(join(__dirname, '../../../layers/catalogue/server/utils/publicCache.ts'), 'utf8')
  expect(other).toContain(`'cache:nitro:functions:${THEME_PAGE.name}'`)
})

it('no address a visitor types is an Object property name in Nitro\'s calls in flight (#880)', () => {
  for (const slug of ['constructor', 'toString', '__proto__']) expect(THEME_PAGE.getKey(slug) in {}, slug).toBe(false)
})
