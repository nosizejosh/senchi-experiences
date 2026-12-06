/**
 * Cancellation terms (D9, D62, D75): a product's own terms from the partner's
 * Schedule A row, the policy's tiers, the words guests read, and what a
 * cancellation refunds. Pure and unit-tested; the booking server applies the
 * same functions when it copies terms and refunds (#323).
 */

/** One step of a refund scale as guests see it */
export interface RefundTier { minDaysBefore: number, refundPercent: number }
/** One step of a partner's scale: what share the partner keeps */
export interface PartnerTier { minDaysBefore: number, partnerKeepsPercent: number }

/** The launch terms (D9): a full refund 14 days or more before, half at 7 to 13, none under 7 */
export const LAUNCH_TERMS: RefundTier[] = [
  { minDaysBefore: 14, refundPercent: 100 },
  { minDaysBefore: 7, refundPercent: 50 },
  { minDaysBefore: 0, refundPercent: 0 }
]

/**
 * A product's own terms as guest terms (D75): the guest gets back what the
 * partner doesn't keep, so guest terms are never more generous than what
 * the partner's terms let us recover (D9). Null when the product has none.
 */
export function ownTerms(partner: PartnerTier[] | null | undefined): RefundTier[] | null {
  if (!partner?.length) return null
  return [...partner]
    .sort((a, b) => b.minDaysBefore - a.minDaysBefore)
    .map(t => ({ minDaysBefore: t.minDaysBefore, refundPercent: Math.min(100, Math.max(0, 100 - t.partnerKeepsPercent)) }))
}

/** The share refunded when cancelling `daysBefore` whole days before; a scale with no step that fits refunds nothing */
export function refundPercent(tiers: RefundTier[], daysBefore: number): number {
  const step = [...tiers].sort((a, b) => b.minDaysBefore - a.minDaysBefore).find(t => daysBefore >= t.minDaysBefore)
  return step?.refundPercent ?? 0
}

/** Whole days from `today` to the trip's first day, both YYYY-MM-DD in Ghana time */
export const daysBefore = (tripDate: string, today: string) => Math.floor((Date.parse(`${tripDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000)

/**
 * What a guest's cancellation refunds (D75). Each line keeps its share of
 * its amount by its own terms (a product's own) or the booking's; the
 * booking keeps the sum of those, and the guest gets back whatever they paid
 * above it. A deposit smaller than what's kept refunds nothing, and nothing
 * more is asked for. Amounts in pesewas; kept rounded up, refunds down.
 */
export function cancellationRefund(o: { daysBefore: number, paidPesewas: number, lines: Array<{ amountPesewas: number | null, terms: RefundTier[] | null }>, policy: RefundTier[] }): { keptPesewas: number, refundPesewas: number } {
  const kept = o.lines.reduce((sum, l) => {
    if (!l.amountPesewas) return sum
    const back = refundPercent(l.terms ?? o.policy, o.daysBefore)
    return sum + Math.ceil(l.amountPesewas * (100 - back) / 100)
  }, 0)
  return { keptPesewas: kept, refundPesewas: Math.max(0, o.paidPesewas - kept) }
}

/**
 * The refund tiers in one line: "Cancel 14 or more days before for a full
 * refund, 7 to 13 days before for half, and no refund within 7 days."
 */
export function termsLine(tiers: RefundTier[] | null | undefined): string | null {
  const t = [...(tiers ?? [])].sort((a, b) => b.minDaysBefore - a.minDaysBefore)
  if (!t.length) return null
  const share = (p: number) => p >= 100 ? 'a full refund' : p === 50 ? 'half' : `${p}% back`
  const parts: string[] = []
  t.forEach((x, i) => {
    const upper = i > 0 ? t[i - 1]!.minDaysBefore - 1 : null
    if (x.refundPercent <= 0) {
      parts.push(upper != null ? `no refund within ${upper + 1} days` : 'no refund')
      return
    }
    const when = upper == null
      ? (x.minDaysBefore > 0 ? `${x.minDaysBefore} or more days before` : 'any time before')
      : x.minDaysBefore === upper ? `${x.minDaysBefore} days before` : `${x.minDaysBefore} to ${upper} days before`
    parts.push(`${when} for ${share(x.refundPercent)}`)
  })
  const [first, ...rest] = parts
  const lead = first!.startsWith('no refund') ? `${first!.charAt(0).toUpperCase()}${first!.slice(1)}` : `Cancel ${first}`
  return `${lead}${rest.length ? `${rest.length > 1 ? `, ${rest.slice(0, -1).join(', ')}` : ''}, and ${rest.at(-1)}` : ''}.`
}

/** Two scales say the same thing */
export const sameTerms = (a: RefundTier[] | null, b: RefundTier[] | null) => JSON.stringify(a ?? []) === JSON.stringify(b ?? [])
