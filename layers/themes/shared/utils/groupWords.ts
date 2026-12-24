/**
 * An occasion's group size in one line (#674, D297): from whichever comes
 * first, its own largest group or its host's, the host prices the day.
 * Bigger than the occasion's own largest can't be planned on the site.
 */
export function groupWords(g: { min: number, max: number, aboveMaxBy?: string } | null, hostTakes?: number): string | null {
  if (!g) return null
  const range = g.min === g.max ? `${g.min}` : `${g.min} to ${g.max}`
  const people = g.max === 1 ? 'person' : 'people'
  const quoteAbove = hostTakes != null && hostTakes < g.max ? Math.max(hostTakes, g.min - 1) : g.aboveMaxBy === 'quote' ? g.max : null
  const above = quoteAbove != null ? (quoteAbove < g.min ? '; by quote' : `; more than ${quoteAbove} by quote`) : g.aboveMaxBy === 'on_request' ? `; more than ${g.max} on request` : ''
  return `${range} ${people}${above}`
}
