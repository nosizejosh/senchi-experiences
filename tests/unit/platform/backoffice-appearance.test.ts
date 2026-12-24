/**
 * Light or dark in the back office (#143, D283): Nuxt UI's colour mode stays
 * off, the menu offers only Light and Dark, and the class is set by the admin
 * layout alone, so nothing a guest sees can turn dark.
 * The browser side is scripts/backoffice-check.mjs in the smoke test.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = join(__dirname, '../../..')
const read = (p: string) => readFileSync(join(root, p), 'utf8')
const files = (dir: string): string[] => readdirSync(join(root, dir)).flatMap((name) => {
  const p = `${dir}/${name}`
  return statSync(join(root, p)).isDirectory() ? files(p) : /\.(vue|ts)$/.test(name) ? [p] : []
})

describe('back-office appearance (D283)', () => {
  it('Nuxt UI colour mode is off', () => {
    expect(read('nuxt.config.ts')).toMatch(/ui:\s*\{[\s\S]*?colorMode:\s*false/)
  })

  it('the user menu offers Light and Dark and changes no Nuxt UI colours', () => {
    const menu = read('layers/shell/app/components/UserMenu.vue')
    expect(menu).toContain("(['light', 'dark'] as const)")
    expect(menu).not.toMatch(/useColorMode|colorMode\.preference/)
    expect(menu).not.toMatch(/appConfig\.ui\.colors\.\w+\s*=/)
  })

  it('only the admin layout puts the dark class on the page', () => {
    const users = [...files('app'), ...files('layers')]
      .filter(p => !p.endsWith('useBackofficeAppearance.ts') && read(p).includes('useBackofficeAppearance'))
      .sort()
    expect(users).toEqual(['layers/shell/app/components/UserMenu.vue', 'layers/shell/app/layouts/admin.vue'])
  })
})
