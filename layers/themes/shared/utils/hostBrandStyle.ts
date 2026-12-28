/**
 * A host's brand as its guest pages draw it (#142, D304). Kept apart from
 * `hostBrand.ts` (its checks, billing and invoices), so a stay's page
 * downloads only this (#1174).
 */
import { mix, safeTokens, type ThemeTokens } from './themeSkin'

/** What a guest page needs to draw a host's brand: nothing about billing */
export interface PublicBrand {
  name: string
  logo: string | null
  tokens: Pick<ThemeTokens, 'accent' | 'accentInk' | 'headingFont' | 'radius'>
}

/**
 * The design system's variables a brand changes on its own pages: main buttons
 * and corners (guest buttons read these, not the theme's accent). The corners
 * keep the design system's steps around the chosen one. Focus, success,
 * warning, spacing and type sizes are never touched.
 */
export function brandStyle(tokens: PublicBrand['tokens']): string {
  const t = safeTokens(tokens)
  const step = (times: number) => `calc(${t.radius} * ${times})`
  return Object.entries({
    '--ds-primary': t.accent,
    '--ds-primary-hover': mix(t.accent, '#000000', 0.88),
    '--ds-on-primary': t.accentInk,
    '--ds-radius-s': step(0.5),
    '--ds-radius-m': step(1),
    '--ds-radius-l': step(1.5),
    '--ds-radius-xl': step(2)
  }).map(([k, v]) => `${k}: ${v}`).join('; ')
}
