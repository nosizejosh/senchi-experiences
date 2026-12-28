import type { GuestTaxes } from './tax'

/**
 * One line under a total or a share that says what it includes (#568, D225),
 * where there's no room for every tax (the planner's dock, a group member's
 * share): the taxes guests may see, summed, as a part of `ofPesewas` when that
 * is a share of the whole. `pesewas` is null when some tax isn't itemised for
 * guests, so the line says "taxes and levies" with no amount. Null when the
 * price carries no taxes. Kept apart from `tax.ts` (the settings and the
 * sums), so the planner downloads only this (#1166).
 */
export function taxesIncluded(g: GuestTaxes | null | undefined, part?: { ofPesewas: number, totalPesewas: number | null }): { pesewas: number | null } | null {
  if (!g || (!g.lines.length && !g.more)) return null
  if (part && (!part.totalPesewas || part.totalPesewas <= 0)) return null
  if (g.more) return { pesewas: null }
  const sum = g.lines.reduce((n, l) => n + l.amountPesewas, 0)
  if (!part) return { pesewas: sum }
  return { pesewas: Math.round(sum * Math.max(0, part.ofPesewas) / part.totalPesewas!) }
}
