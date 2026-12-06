/**
 * Theme look tokens → CSS variables (#25, TRD Front end).
 *
 * A theme carries eight tokens (seeds/themes.json). `themeCssVars()` turns
 * them into the variables every guest component reads: our own --theme-*
 * names, plus Nuxt UI's --ui-* so its buttons, cards and inputs re-skin with
 * no per-component code. Values are validated because they are written into
 * a style attribute: anything that isn't a plain colour, size or font name
 * falls back to the default look rather than reaching the page.
 *
 * Shared by the app and the server (Nuxt `shared/`), and unit-tested in
 * tests/unit/themes/theme-skin.test.ts.
 */

import { DEFAULT_MOTION, isMotionMood, type MotionMood } from './motion'

export interface ThemeTokens {
  background: string
  surface: string
  ink: string
  accent: string
  accentInk: string
  headingFont: string
  bodyFont: string
  radius: string
  /** How the occasion's pages move (#113, D95): lively, easy, crisp or still */
  motion: MotionMood
}

/**
 * The site's own look, used for pages without a theme and for bad tokens:
 * the design system's guest mode (D36; layers/themes/design/tokens.json).
 * tests/unit/themes/design-system.test.ts keeps the two in step.
 */
export const DEFAULT_THEME_TOKENS: ThemeTokens = {
  background: '#FFFFFF', // surface
  surface: '#F7F7F7', // surface-muted
  ink: '#222222', // ink
  accent: '#C8481A', // primary (ember)
  accentInk: '#FFFFFF', // on-primary
  headingFont: 'Plus Jakarta Sans',
  bodyFont: 'Plus Jakarta Sans',
  radius: '0.75rem', // radius-m
  motion: DEFAULT_MOTION
}

const HEX = /^#[0-9a-fA-F]{6}$/
const SIZE = /^(0|\d{1,2}(\.\d{1,3})?(rem|px))$/
const FONT = /^[A-Za-z0-9 ]{2,40}$/

const COLOUR_KEYS = ['background', 'surface', 'ink', 'accent', 'accentInk'] as const

/** Tokens with every invalid value replaced by the default */
export function safeTokens(input: Partial<Record<keyof ThemeTokens, unknown>> | null | undefined): ThemeTokens {
  const t = { ...DEFAULT_THEME_TOKENS }
  if (!input) return t
  for (const k of COLOUR_KEYS) {
    const v = input[k]
    if (typeof v === 'string' && HEX.test(v)) t[k] = v.toUpperCase()
  }
  for (const k of ['headingFont', 'bodyFont'] as const) {
    const v = input[k]
    if (typeof v === 'string' && FONT.test(v)) t[k] = v
  }
  if (typeof input.radius === 'string' && SIZE.test(input.radius)) t.radius = input.radius
  if (isMotionMood(input.motion)) t.motion = input.motion
  return t
}

function rgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function toHex([r, g, b]: [number, number, number]): string {
  return `#${[r, g, b].map(v => Math.round(v).toString(16).padStart(2, '0')).join('')}`.toUpperCase()
}

/** `share` of colour a mixed into b, in sRGB (the same as CSS color-mix in srgb) */
export function mix(a: string, b: string, share: number): string {
  const [ar, ag, ab] = rgb(a)
  const [br, bg, bb] = rgb(b)
  return toHex([ar * share + br * (1 - share), ag * share + bg * (1 - share), ab * share + bb * (1 - share)])
}

/** WCAG 2 contrast ratio between two hex colours */
export function contrastRatio(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, b] = rgb(hex).map((v) => {
      const c = v / 255
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
    }) as [number, number, number]
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

/** Share of ink in muted text; tests keep it at AA contrast on every theme */
export const MUTED_INK_SHARE = 0.78

/** Theme fonts that are serifs; any other font falls back to a sans while it loads */
const SERIF_FONTS = new Set(['Cormorant Garamond', 'DM Serif Display', 'Source Serif 4', 'Fraunces'])
const fontStack = (name: string) => `'${name}', ${SERIF_FONTS.has(name) ? 'ui-serif, Georgia, serif' : 'ui-sans-serif, system-ui, sans-serif'}`

/**
 * The CSS variables for a theme. Derived colours (muted text, borders, the
 * elevated surface) are computed here, not with color-mix() in CSS, so the
 * unit tests can check their contrast.
 */
export function themeCssVars(input: Parameters<typeof safeTokens>[0]): Record<string, string> {
  const t = safeTokens(input)
  const muted = mix(t.ink, t.background, MUTED_INK_SHARE)
  const border = mix(t.ink, t.background, 0.14)
  const borderStrong = mix(t.ink, t.background, 0.28)
  const heading = fontStack(t.headingFont)
  const body = fontStack(t.bodyFont)
  return {
    '--theme-bg': t.background,
    '--theme-surface': t.surface,
    '--theme-ink': t.ink,
    '--theme-muted': muted,
    '--theme-accent': t.accent,
    '--theme-accent-ink': t.accentInk,
    '--theme-border': border,
    '--theme-radius': t.radius,
    '--theme-font-heading': heading,
    '--theme-font-body': body,
    // Nuxt UI reads these, so its components follow the theme
    '--ui-bg': t.background,
    '--ui-bg-muted': t.surface,
    '--ui-bg-elevated': t.surface,
    '--ui-bg-accented': border,
    '--ui-text': t.ink,
    '--ui-text-highlighted': t.ink,
    '--ui-text-toned': t.ink,
    '--ui-text-muted': muted,
    '--ui-text-dimmed': muted,
    '--ui-text-inverted': t.accentInk,
    '--ui-primary': t.accent,
    '--ui-border': border,
    '--ui-border-muted': border,
    '--ui-border-accented': borderStrong,
    '--ui-radius': t.radius
  }
}

/** The variables as one `style` string, for an element or for <html> */
export function themeStyle(input: Parameters<typeof safeTokens>[0]): string {
  return Object.entries(themeCssVars(input)).map(([k, v]) => `${k}: ${v}`).join('; ')
}
