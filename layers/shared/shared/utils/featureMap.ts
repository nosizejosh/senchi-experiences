/**
 * Reads docs/feature-map.md (#331, D90): one row per thing a person can do,
 * with its routes, manual pages, checks and test-plan sections, and the Gaps
 * list. Used by the coverage test, and by the in-app manual to find
 * the section for the page on screen (#332).
 */

export interface FeatureCheck {
  kind: 'smoke' | 'script' | 'unit' | 'loads' | 'unknown'
  ref: string
}
export interface FeatureRow {
  id: string
  group: string
  what: string
  routes: string[]
  /** `manual/09-catalogue.md` and the heading slug, when the row names one */
  manual: Array<{ file: string, anchor: string | null }>
  checks: FeatureCheck[]
  plan: string
}
export interface FeatureGap { id: string, missing: string, issue: string }

/** GitHub's heading anchor: lower case, punctuation dropped, spaces to hyphens */
export function headingSlug(heading: string) {
  return heading.trim().toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, '').replace(/ /g, '-')
}

const cells = (line: string) => line.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim())
const parts = (cell: string) => cell.split(/<br\s*\/?>/).map(s => s.trim()).filter(s => s && s !== '—')

function check(s: string): FeatureCheck {
  if (s.startsWith('smoke:')) return { kind: 'smoke', ref: s.slice(6).trim() }
  if (/^scripts\/\S+\.mjs$/.test(s)) return { kind: 'script', ref: s }
  if (/^tests\/unit\/\S+\.test\.ts$/.test(s)) return { kind: 'unit', ref: s }
  if (s === 'loads') return { kind: 'loads', ref: s }
  return { kind: 'unknown', ref: s }
}

export function parseFeatureMap(md: string) {
  const rows: FeatureRow[] = []
  const gaps: FeatureGap[] = []
  let group = ''
  for (const line of md.split('\n')) {
    const h = line.match(/^## (.+)$/)
    if (h) { group = h[1]!; continue }
    if (!line.startsWith('|')) continue
    const c = cells(line)
    if (!/^[A-Z]\d+$/.test(c[0] ?? '')) continue
    if (group === 'Gaps') {
      gaps.push({ id: c[0]!, missing: c[1] ?? '', issue: c[2] ?? '' })
      continue
    }
    const [id, what = '', route = '', manual = '', checks = '', plan = ''] = c
    rows.push({
      id: id!,
      group,
      what,
      routes: [...route.matchAll(/`([^`]+)`/g)].map(m => m[1]!),
      manual: [...manual.matchAll(/\]\((manual\/[^)#\s]+\.md)(?:#([^)\s]+))?\)/g)].map(m => ({ file: m[1]!, anchor: m[2] ?? null })),
      checks: parts(checks).map(check),
      plan
    })
  }
  return { rows, gaps }
}


/**
 * A page's route as the feature map writes it, from the router's record path,
 * for the "?" button (#332): `/admin/:tenant_slug()/catalogue/products/:id()`
 * → `/admin/[tenant_slug]/catalogue/products/[id]`; `/lab/help/:slug?` →
 * `/lab/help/[[slug]]`.
 */
export function routePattern(recordPath: string) {
  return recordPath
    .replace(/:(\w+)\(\.\*\)\*/g, '[...$1]')
    .replace(/:(\w+)(?:\([^)]*\))?\?/g, '[[$1]]')
    .replace(/:(\w+)(?:\([^)]*\))?/g, '[$1]')
    .replace(/(.)\/$/, '$1')
}
