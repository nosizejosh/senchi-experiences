/**
 * How many of the group each of a booking's stops is for (#829, D363): the
 * share its line keeps, or null for everyone. Flats shared by the group take
 * everyone between them. Staff who took one off a quote, or put another in,
 * arranged the beds themselves: then nobody's share is known, and each flat
 * counts everyone. By product, since a stop on several lines (a pick-up's
 * cars, one more night) is for the same people. Pure, unit-tested in
 * tests/unit/booking/group-shares.test.ts. Give it the lines still standing.
 */
export function groupShares(lines: Array<{ productSlug: string, priceBasis: string | null, guests: number | null }>, guests: number): Map<string, number | null> {
  const nights = lines.filter(l => l.priceBasis === 'night')
  const beds = [...new Map(nights.map(l => [l.productSlug, l.guests])).values()]
  const shared = beds.reduce<number>((n, g) => n + (g ?? guests), 0) === guests
  const out = new Map<string, number | null>()
  for (const l of lines) if (!out.has(l.productSlug)) out.set(l.productSlug, l.priceBasis === 'night' && !shared ? null : l.guests)
  return out
}
