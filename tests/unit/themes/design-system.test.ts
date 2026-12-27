/**
 * The design system in code (#139, D36): the generated CSS matches the
 * tokens, every mode passes contrast, and the site's default look is the
 * design system's guest mode.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CSS_PATH, DARK_CSS_PATH, DARK_MODES, TOKENS_PATH, designSystemCss, designSystemDarkCss } from '../../../scripts/design-css.mjs'
import { DEFAULT_THEME_TOKENS, contrastRatio, mix } from '../../../layers/themes/shared/utils/themeSkin'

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
    ['on-primary', 'danger', 4.5], ['on-primary', 'danger-hover', 4.5], ['on-primary', 'success', 4.5], ['on-primary', 'success-hover', 4.5], ['on-primary', 'warning', 4.5], ['on-primary', 'warning-hover', 4.5],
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

describe('Nuxt UI\'s warning colour follows the design system (#238, D143)', () => {
  const main = readFileSync(join(__dirname, '../../../app/assets/css/main.css'), 'utf8')
  const light = main.match(/:root:not\(\.dark\)\s*\{([^}]*)\}/)?.[1] ?? ''

  it('light mode sets --ui-warning from the design system\'s warning', () => {
    expect(light).toMatch(/--ui-warning:\s*var\(--ds-warning\)/)
  })

  it('subtle and soft alerts and badges (the colour on its own 10% tint) pass AA on every back-office surface', () => {
    for (const mode of ['backoffice', 'partner']) {
      for (const surface of ['surface', 'surface-raised', 'surface-muted']) {
        const bg = mix(color('warning', mode), color(surface, mode), 0.1)
        expect(contrastRatio(color('warning', mode), bg), `${mode}: warning on its tint over ${surface}`).toBeGreaterThanOrEqual(4.5)
      }
    }
  })

  it('Nuxt UI\'s own shade 500 does not: why the colour is set', () => {
    expect(contrastRatio('#F59E0B', mix('#F59E0B', color('surface', 'backoffice'), 0.1))).toBeLessThan(3)
  })
})

describe('Nuxt UI\'s error and success colours follow the design system (#499)', () => {
  const main = readFileSync(join(__dirname, '../../../app/assets/css/main.css'), 'utf8')
  const light = main.match(/:root:not\(\.dark\)\s*\{([^}]*)\}/)?.[1] ?? ''
  const pairs = [['error', 'danger'], ['success', 'success']] as const

  it('light mode maps --ui-error and --ui-success to the design system', () => {
    expect(light).toMatch(/--ui-error:\s*var\(--ds-danger\)/)
    expect(light).toMatch(/--ui-success:\s*var\(--ds-success\)/)
  })

  it('subtle badges and alerts pass AA on every back-office surface, and a solid button passes with white text', () => {
    for (const [, token] of pairs) {
      expect(contrastRatio('#ffffff', color(token, 'backoffice')), `white on solid ${token}`).toBeGreaterThanOrEqual(4.5)
      for (const mode of ['backoffice', 'partner']) {
        for (const surface of ['surface', 'surface-raised', 'surface-muted']) {
          const bg = mix(color(token, mode), color(surface, mode), 0.1)
          expect(contrastRatio(color(token, mode), bg), `${mode}: ${token} on its tint over ${surface}`).toBeGreaterThanOrEqual(4.5)
        }
      }
    }
  })

  it('Nuxt UI\'s own shade 500 does not: why they are set', () => {
    expect(contrastRatio('#ffffff', '#EF4444')).toBeLessThan(4.5)
    expect(contrastRatio('#22C55E', mix('#22C55E', color('surface', 'backoffice'), 0.1))).toBeLessThan(3)
  })
})

describe('Nuxt UI\'s info colour follows the design system (#471)', () => {
  const main = readFileSync(join(__dirname, '../../../app/assets/css/main.css'), 'utf8')
  const light = main.match(/:root:not\(\.dark\)\s*\{([^}]*)\}/)?.[1] ?? ''

  it('light mode maps --ui-info to the design system\'s focus blue', () => {
    expect(light).toMatch(/--ui-info:\s*var\(--ds-focus\)/)
  })

  it('soft and subtle info badges pass AA on every back-office surface; Nuxt UI\'s blue 500 does not', () => {
    for (const mode of ['backoffice', 'partner']) {
      for (const surface of ['surface', 'surface-raised', 'surface-muted']) {
        const bg = mix(color('focus', mode), color(surface, mode), 0.1)
        expect(contrastRatio(color('focus', mode), bg), `${mode}: info on its tint over ${surface}`).toBeGreaterThanOrEqual(4.5)
      }
    }
    expect(contrastRatio('#2B7FFF', mix('#2B7FFF', color('surface', 'backoffice'), 0.1))).toBeLessThan(4.5)
  })
})

describe('Nuxt UI\'s primary in the back office and partner mode (#595, D246)', () => {
  it('subtle and soft primary badges and alerts (the colour on its own 10% tint) pass AA on every surface; white on solid primary too', () => {
    for (const mode of ['backoffice', 'partner']) {
      expect(contrastRatio('#ffffff', color('primary', mode)), `${mode}: white on solid primary`).toBeGreaterThanOrEqual(4.5)
      for (const surface of ['surface', 'surface-raised', 'surface-muted']) {
        const bg = mix(color('primary', mode), color(surface, mode), 0.1)
        expect(contrastRatio(color('primary', mode), bg), `${mode}: primary on its tint over ${surface}`).toBeGreaterThanOrEqual(4.5)
      }
    }
  })
  it('the old back-office primary did not: why it changed', () => {
    expect(contrastRatio('#B23F15', mix('#B23F15', color('surface-muted', 'backoffice'), 0.1))).toBeLessThan(4.5)
  })
  it('hover stays darker than the colour it hovers', () => {
    for (const mode of ['backoffice', 'partner']) {
      expect(contrastRatio('#ffffff', color('primary-hover', mode)), mode).toBeGreaterThan(contrastRatio('#ffffff', color('primary', mode)))
    }
  })
})

describe('solid buttons with the pointer on them (#1059, D422)', () => {
  /** Nuxt UI's colour → the design system's token */
  const SOLID: Record<string, string> = { primary: 'primary', error: 'danger', success: 'success', warning: 'warning' }
  const config = readFileSync(join(__dirname, '../../../app/app.config.ts'), 'utf8')
  const tok = (name: string) => (tokens.color.tokens as (Tok & { dark?: Tok['value'] })[]).find(x => x.name === name)
  const darkOf = (name: string, mode: string) => {
    const v = tok(name)!.dark!
    return (typeof v === 'string' ? v : v[mode]!).toUpperCase()
  }

  it('Nuxt UI\'s own hover, 75% of the colour, takes a white label under AA on our light surfaces: why it is set', () => {
    for (const mode of ['backoffice', 'partner']) {
      for (const name of Object.values(SOLID)) {
        for (const surface of ['surface', 'surface-raised']) {
          expect(contrastRatio('#ffffff', mix(color(name, mode), color(surface, mode), 0.75)), `${mode}: white on 75% ${name} over ${surface}`).toBeLessThan(4.5)
        }
      }
    }
  })

  it('each solid colour hovers and presses to its own token', () => {
    for (const [ui, name] of Object.entries(SOLID)) {
      expect(tok(`${name}-hover`), `${name}-hover`).toBeTruthy()
      // Primary goes through --ui-primary-hover, so that a theme preview can keep the occasion's colour
      const to = ui === 'primary' ? '--ui-primary-hover' : `--ds-${name}-hover`
      expect(config, `app.config.ts: ${ui}`).toContain(`{ color: '${ui}', variant: 'solid', class: 'hover:bg-(${to}) active:bg-(${to})' }`)
    }
    const css = readFileSync(join(__dirname, '../../../app/assets/css/backoffice.css'), 'utf8')
    expect(css).toMatch(/:root\s*\{\s*--ui-primary-hover:\s*var\(--ds-primary-hover\);\s*\}/)
  })

  it('a theme preview\'s button keeps the occasion\'s colour under the pointer: its label may be dark, and darker would hide it', () => {
    const css = readFileSync(join(__dirname, '../../../app/assets/css/backoffice.css'), 'utf8')
    expect(css).toMatch(/\.theme-scope\s*\{\s*--ui-primary-hover:\s*var\(--ui-primary\);\s*\}/)
    // Why not 12% darker there too: dark ink on a bright accent loses contrast as the accent darkens
    expect(contrastRatio('#222222', mix('#F2B33D', '#000000', 0.88))).toBeLessThan(contrastRatio('#222222', '#F2B33D'))
  })

  it('the hover colour is further from the label than the colour at rest: darker in light mode, lighter in dark', () => {
    for (const mode of ['backoffice', 'partner']) {
      for (const name of Object.values(SOLID)) {
        const on = color('on-primary', mode)
        expect(contrastRatio(on, color(`${name}-hover`, mode)), `${mode}: ${name}`).toBeGreaterThan(contrastRatio(on, color(name, mode)))
        expect(contrastRatio(darkOf('on-primary', mode), darkOf(`${name}-hover`, mode)), `dark ${mode}: ${name}`).toBeGreaterThan(contrastRatio(darkOf('on-primary', mode), darkOf(name, mode)))
      }
    }
  })

  it('no page fills a button with a colour that has no hover token', () => {
    const vue = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(e => e.name === 'node_modules' || e.name.startsWith('.') ? [] : e.isDirectory() ? vue(join(dir, e.name)) : e.name.endsWith('.vue') ? [join(dir, e.name)] : [])
    const root = join(__dirname, '../../..')
    const other: string[] = []
    for (const file of [...vue(join(root, 'app')), ...vue(join(root, 'layers'))]) {
      for (const tag of readFileSync(file, 'utf8').match(/<UButton\b[^>]*>/g) ?? []) {
        const colour = / color="([a-z]+)"/.exec(tag)?.[1] ?? 'primary'
        const variant = / variant="([a-z]+)"/.exec(tag)?.[1] ?? (/ :variant=/.test(tag) ? 'bound' : 'solid')
        // A solid neutral button is ink, and Nuxt UI fades it to 90%: 12:1 and more
        if (variant === 'solid' && colour !== 'neutral' && !SOLID[colour]) other.push(`${file.slice(root.length + 1)}: a solid ${colour} button. Give ${colour} a hover token and a line in app.config.ts (D422)`)
      }
    }
    expect(other).toEqual([])
  })
})

describe('dark theme (#143, D303)', () => {
  const dark = (name: string, mode: string) => {
    const t = (tokens.color.tokens as (Tok & { dark?: Tok['value'] })[]).find(x => x.name === name)
    const v = t?.dark
    if (!v) throw new Error(`no dark value for ${name}`)
    return (typeof v === 'string' ? v : v[mode]!).toUpperCase()
  }
  const surfaces = ['surface', 'surface-raised', 'surface-muted', 'surface-tint']

  it('every colour token has a dark value in every mode', () => {
    for (const t of tokens.color.tokens as Tok[]) {
      for (const mode of modes) expect(dark(t.name, mode), `${t.name} in ${mode}`).toMatch(/^#[0-9A-F]{6}$/)
    }
  })

  it('the committed dark CSS is generated from the tokens (run node scripts/design-css.mjs)', () => {
    expect(readFileSync(DARK_CSS_PATH, 'utf8')).toBe(designSystemDarkCss(tokens))
  })

  it('only the back office gets it: nothing for guest mode, so guest pages never turn dark', () => {
    expect(DARK_MODES).toEqual(['backoffice', 'partner'])
    expect(readFileSync(DARK_CSS_PATH, 'utf8')).not.toContain('data-mode="guest"')
    expect(readFileSync(CSS_PATH, 'utf8')).not.toContain('.dark')
  })

  for (const mode of ['guest', 'backoffice', 'partner']) {
    it(`passes contrast in dark ${mode} mode`, () => {
      const check = (fg: string, bg: string, min: number) =>
        expect(contrastRatio(dark(fg, mode), dark(bg, mode)), `${fg} on ${bg}`).toBeGreaterThanOrEqual(min)
      for (const bg of [...surfaces, 'calm']) check('ink', bg, 4.5)
      for (const bg of surfaces) {
        for (const fg of ['ink-muted', 'primary', 'success', 'warning', 'danger', 'focus']) check(fg, bg, 4.5)
      }
      for (const bg of ['primary', 'primary-hover', 'lagoon-deep', 'hibiscus-deep', 'success', 'success-hover', 'warning', 'warning-hover', 'danger', 'danger-hover', 'focus']) check('on-primary', bg, 4.5)
      check('on-primary', 'ink', 4.5) // a solid neutral button
      for (const bg of ['surface', 'surface-raised']) {
        check('line-strong', bg, 3)
        check('focus', bg, 3)
      }
    })

    it(`subtle and soft badges and alerts pass in dark ${mode} mode (the colour on its own 10% tint)`, () => {
      for (const fg of ['primary', 'success', 'warning', 'danger', 'focus']) {
        for (const surface of ['surface', 'surface-raised', 'surface-muted']) {
          const bg = mix(dark(fg, mode), dark(surface, mode), 0.1)
          expect(contrastRatio(dark(fg, mode), bg), `${fg} on its tint over ${surface}`).toBeGreaterThanOrEqual(4.5)
        }
      }
    })
  }

  it('the back office maps Nuxt UI\'s dark variables to the tokens', () => {
    const css = readFileSync(join(__dirname, '../../../app/assets/css/backoffice.css'), 'utf8')
    expect(css).toContain('@import "./design-system-dark.css"')
    // The whole selector list: the back office, the partner pages and theme previews
    const block = css.match(/html\.dark\[data-mode='backoffice'\],\s*html\.dark\[data-mode='partner'\],\s*html\.dark\[data-mode\] \.theme-scope\s*\{(\s*--ui-[^}]*)\}/)?.[1] ?? ''
    for (const [ui, ds] of [['primary', 'primary'], ['warning', 'warning'], ['error', 'danger'], ['success', 'success'], ['info', 'focus'], ['bg', 'surface'], ['text', 'ink'], ['text-inverted', 'on-primary'], ['border', 'line']]) {
      expect(block, `--ui-${ui}`).toContain(`--ui-${ui}: var(--ds-${ds});`)
    }
  })
})
