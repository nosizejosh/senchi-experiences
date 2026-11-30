/**
 * The design system in code (#139, D36): the generated CSS matches the
 * tokens, every mode passes contrast, and the site's default look is the
 * design system's guest mode.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { CSS_PATH, TOKENS_PATH, designSystemCss } from '../../../scripts/design-css.mjs'
import { DEFAULT_THEME_TOKENS, contrastRatio } from '../../../layers/themes/shared/utils/themeSkin'

interface Tok { name: string, value: string | Record<string, string> }
const tokens = JSON.parse(readFileSync(TOKENS_PATH, 'utf8'))
const modes: string[] = tokens.color.themes.map((t: { id: string }) => t.id)
const color = (name: string, mode: string) => {
  const t = (tokens.color.tokens as Tok[]).find(x => x.name === name)
  if (!t) throw new Error(`no token ${name}`)
  return (typeof t.value === 'string' ? t.value : t.value[mode] ?? t.value[modes[0]!])!.toUpperCase()
}

describe('design system tokens', () => {
  it('has the three modes, guest first', () => {
    expect(modes).toEqual(['guest', 'backoffice', 'partner'])
  })

  it('the committed CSS is generated from the tokens (run node scripts/design-css.mjs)', () => {
    expect(readFileSync(CSS_PATH, 'utf8')).toBe(designSystemCss(tokens))
  })

  const text: [string, string, number][] = [
    ['ink', 'surface', 4.5], ['ink', 'surface-muted', 4.5], ['ink', 'surface-tint', 4.5], ['ink', 'calm', 4.5],
    ['ink-muted', 'surface', 4.5], ['ink-muted', 'surface-raised', 4.5], ['ink-muted', 'surface-muted', 4.5], ['ink-muted', 'surface-tint', 4.5],
    ['on-primary', 'primary', 4.5], ['on-primary', 'primary-hover', 4.5], ['on-primary', 'lagoon-deep', 4.5], ['on-primary', 'hibiscus-deep', 4.5],
    ['success', 'surface', 4.5], ['warning', 'surface', 4.5], ['danger', 'surface', 4.5],
    ['line-strong', 'surface', 3], ['focus', 'surface', 3]
  ]
  for (const mode of ['guest', 'backoffice', 'partner']) {
    it(`passes contrast in ${mode} mode`, () => {
      for (const [fg, bg, min] of text) {
        expect(contrastRatio(color(fg, mode), color(bg, mode)), `${fg} on ${bg}`).toBeGreaterThanOrEqual(min)
      }
    })
  }

  it('bright fills stay fills: too pale for text on white', () => {
    for (const fill of ['sun', 'mango', 'lagoon', 'hibiscus']) {
      expect(contrastRatio(color(fill, 'guest'), '#FFFFFF')).toBeLessThan(4.5)
    }
  })
})

describe('default look', () => {
  it('is the design system guest mode', () => {
    expect(DEFAULT_THEME_TOKENS.background).toBe(color('surface', 'guest'))
    expect(DEFAULT_THEME_TOKENS.surface).toBe(color('surface-muted', 'guest'))
    expect(DEFAULT_THEME_TOKENS.ink).toBe(color('ink', 'guest'))
    expect(DEFAULT_THEME_TOKENS.accent).toBe(color('primary', 'guest'))
    expect(DEFAULT_THEME_TOKENS.accentInk).toBe(color('on-primary', 'guest'))
    expect(tokens.type.families.sans).toContain(DEFAULT_THEME_TOKENS.headingFont)
  })
})
