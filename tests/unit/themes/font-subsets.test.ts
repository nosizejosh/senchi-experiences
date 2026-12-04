/**
 * The fonts inlined in every page (#248): Latin faces for every family,
 * Latin Extended for the platform font (the cedi sign), size-matched
 * fallbacks, and nothing in Cyrillic, Greek or Vietnamese.
 */
import { describe, expect, it } from 'vitest'
import { filterInlineFontsModule, keepFontFaces } from '../../../layers/themes/build/fontSubsets'

const face = (family: string, range?: string) => `@font-face{font-family:${family};src:url(/x.woff2)format("woff2");font-weight:600${range ? `;unicode-range:${range}` : ''}}`
const LATIN = 'U+??,U+131,U+152-153,U+2BB-2BC'
const EXT = 'U+100-2BA,U+2BD-2C5'
const CYRILLIC = 'U+301,U+400-45F'
const VIET = 'U+102-103,U+110-111'
const GREEK = 'U+370-377'
const css = [
  face('Plus Jakarta Sans', LATIN), face('Plus Jakarta Sans', EXT), face('Plus Jakarta Sans', CYRILLIC), face('Plus Jakarta Sans', VIET),
  face('Inter', LATIN), face('Inter', EXT), face('Inter', GREEK), face('Inter', 'U+1F??'),
  face('"Source Serif 4"', 'U+0000-00FF,U+0131'),
  face('Plus Jakarta Sans Fallback\\: Arial', 'U+0-2CC,U+2CE-2D7'),
  face('Outfit')
].join('')

describe('keepFontFaces', () => {
  const kept = keepFontFaces(css, ['Plus Jakarta Sans'])
  const families = (kept.match(/@font-face\{[^}]*\}/g) ?? []).map(r => `${r.match(/font-family:([^;]+)/)![1]} ${r.match(/unicode-range:([^,;}]+)/)?.[1] ?? '-'}`)
  it('keeps Latin for everyone, Latin Extended for the platform font, fallbacks and faces without a range', () => {
    expect(families).toEqual([
      'Plus Jakarta Sans U+??',
      'Plus Jakarta Sans U+100-2BA',
      'Inter U+??',
      '"Source Serif 4" U+0000-00FF',
      'Plus Jakarta Sans Fallback\\: Arial U+0-2CC',
      'Outfit -'
    ])
  })
  it('rewrites the inlined fonts module', () => {
    const code = `export const css = ${JSON.stringify(css)}\nexport const applyRuntimeBase = true`
    const out = filterInlineFontsModule(code, ['Plus Jakarta Sans'])
    expect(out).toContain('export const applyRuntimeBase = true')
    expect(JSON.parse(out.match(/export const css = (".*")/)![1]!)).toBe(keepFontFaces(css, ['Plus Jakarta Sans']))
  })
})
