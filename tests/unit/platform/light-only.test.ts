/**
 * The back office is light only, in the design system's colours (D111, #372):
 * Nuxt UI's colour mode stays off, and the user menu changes no colours.
 * The browser side is scripts/backoffice-check.mjs in the smoke test.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = join(__dirname, '../../..')
const read = (p: string) => readFileSync(join(root, p), 'utf8')

describe('light only, design-system colours (D111)', () => {
  it('Nuxt UI colour mode is off', () => {
    expect(read('nuxt.config.ts')).toMatch(/ui:\s*\{[\s\S]*?colorMode:\s*false/)
  })

  it('the user menu neither switches dark mode nor changes Nuxt UI colours', () => {
    const menu = read('layers/shell/app/components/UserMenu.vue')
    expect(menu).not.toMatch(/useColorMode|colorMode\.preference/)
    expect(menu).not.toMatch(/appConfig\.ui\.colors\.\w+\s*=/)
  })
})
