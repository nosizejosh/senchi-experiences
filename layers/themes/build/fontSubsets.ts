/**
 * Keep only the @font-face rules guest pages need (#248). @nuxt/fonts inlines
 * every face of every global family in every page, and with the npm provider
 * it brings each package's Cyrillic, Greek and Vietnamese faces whatever the
 * `subsets` option says. This keeps the Latin faces, the Latin Extended faces
 * of the platform font (they hold the cedi sign for prices), and the size-
 * matched fallbacks, and drops the rest: they were never downloaded for
 * English text, but every page carried their rules.
 */
const FACE = /@font-face\{[^}]*\}/g

export function keepFontFaces(css: string, latinExtFor: string[]): string {
  return css.replace(FACE, (rule) => {
    const range = rule.match(/unicode-range:([^;}]+)/)?.[1]?.trim()
    const family = rule.match(/font-family:\s*"?([^";}]+)"?/)?.[1]?.trim() ?? ''
    // A size-matched fallback ("Plus Jakarta Sans Fallback: Arial"), or a face with no range
    if (!range || /Fallback/.test(family)) return rule
    // Latin: U+0000-00FF, written U+?? or U+0-FF once minified
    if (/^U\+(\?\?|0+-0*FF)(,|$)/i.test(range)) return rule
    // Latin Extended starts at U+0100
    if (/^U\+0*100-0*2BA(,|$)/i.test(range) && latinExtFor.includes(family)) return rule
    return ''
  })
}

/** Rewrites @nuxt/fonts' inlined CSS module (`export const css = "…"`) */
export function filterInlineFontsModule(code: string, latinExtFor: string[]): string {
  return code.replace(/export const css = ("(?:[^"\\]|\\.)*")/, (_, json: string) => `export const css = ${JSON.stringify(keepFontFaces(JSON.parse(json) as string, latinExtFor))}`)
}
