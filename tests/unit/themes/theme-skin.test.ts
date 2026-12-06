/**
 * Theme skins (#25): tokens become safe CSS variables, every derived colour
 * keeps AA contrast on every seeded theme, and every theme font is self-hosted.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_THEME_TOKENS,
  contrastRatio,
  mix,
  safeTokens,
  themeCssVars,
  themeStyle
} from '../../../layers/themes/shared/utils/themeSkin'

const root = join(__dirname, '../../..')
const themes = JSON.parse(readFileSync(join(root, 'seeds/themes.json'), 'utf8')).themes as { slug: string, tokens: Record<string, string> }[]
const layerConfig = readFileSync(join(root, 'layers/themes/nuxt.config.ts'), 'utf8')

describe('safeTokens', () => {
  it('keeps valid tokens', () => {
    const t = themes[0]!.tokens
    expect(safeTokens(t)).toEqual({ ...t, background: t.background!.toUpperCase(), surface: t.surface!.toUpperCase(), ink: t.ink!.toUpperCase(), accent: t.accent!.toUpperCase(), accentInk: t.accentInk!.toUpperCase() })
  })

  it('replaces anything that could break out of a style attribute with the default', () => {
    const bad = safeTokens({
      background: 'red; background-image: url(https://evil.example)',
      ink: '#12345',
      accent: 'var(--x)',
      headingFont: "Inter'; color: red",
      bodyFont: '<script>',
      radius: '1rem; position: fixed'
    })
    expect(bad.background).toBe(DEFAULT_THEME_TOKENS.background)
    expect(bad.ink).toBe(DEFAULT_THEME_TOKENS.ink)
    expect(bad.accent).toBe(DEFAULT_THEME_TOKENS.accent)
    expect(bad.headingFont).toBe(DEFAULT_THEME_TOKENS.headingFont)
    expect(bad.bodyFont).toBe(DEFAULT_THEME_TOKENS.bodyFont)
    expect(bad.radius).toBe(DEFAULT_THEME_TOKENS.radius)
  })

  it('falls back to the default look for missing tokens', () => {
    expect(safeTokens(null)).toEqual(DEFAULT_THEME_TOKENS)
    expect(safeTokens({})).toEqual(DEFAULT_THEME_TOKENS)
  })

  it('never lets a semicolon or brace through into the style string', () => {
    const s = themeStyle({ background: '#fff;}', headingFont: 'A;B' })
    for (const part of s.split('; ')) expect(part).toMatch(/^--[a-z-]+: [^;{}]+$/)
  })
})

describe('mix and contrast', () => {
  it('mixes like CSS color-mix in sRGB', () => {
    expect(mix('#000000', '#FFFFFF', 0.5)).toBe('#808080')
    expect(mix('#FF0000', '#0000FF', 1)).toBe('#FF0000')
  })

  it('computes WCAG contrast', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 0)
    expect(contrastRatio('#FFFFFF', '#FFFFFF')).toBeCloseTo(1, 5)
  })
})

describe.each(themes.map(t => [t.slug, t.tokens] as const))('theme %s', (_slug, tokens) => {
  const v = themeCssVars(tokens)

  it('sets the Nuxt UI variables from its tokens', () => {
    expect(v['--ui-primary']).toBe(tokens.accent!.toUpperCase())
    expect(v['--ui-bg']).toBe(tokens.background!.toUpperCase())
    expect(v['--ui-text']).toBe(tokens.ink!.toUpperCase())
    expect(v['--ui-text-inverted']).toBe(tokens.accentInk!.toUpperCase())
    expect(v['--ui-radius']).toBe(tokens.radius)
  })

  it('keeps AA contrast for text, muted text and buttons on its background and surface', () => {
    for (const ground of [v['--theme-bg']!, v['--theme-surface']!]) {
      expect(contrastRatio(v['--theme-ink']!, ground)).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(v['--theme-muted']!, ground)).toBeGreaterThanOrEqual(4.5)
    }
    expect(contrastRatio(v['--theme-accent-ink']!, v['--theme-accent']!)).toBeGreaterThanOrEqual(4.5)
  })

  // Guest body text is in the phone's own font (D54), so only heading fonts are loaded
  it('uses only self-hosted fonts', () => {
    for (const font of [tokens.headingFont]) {
      expect(layerConfig, `${font} missing from layers/themes/nuxt.config.ts fonts.families`).toContain(`name: '${font}'`)
    }
  })
})
