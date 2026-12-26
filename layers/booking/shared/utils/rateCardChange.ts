/**
 * What counts as changing a company's agreed prices (#779, D380), as D326
 * says for a product's own: a save that does asks for two-step sign-in, a
 * reason and the version read, and is kept in the company's price history.
 * A new card does, since its prices reach the company's people at once; a
 * card's note alone doesn't. Pure: the page asks for the reason by the same
 * rule the server refuses by.
 */
import { formatCedis, priceBasisLabel } from '../../../catalogue/shared/utils/money'

/** A card as the history keeps it: which one, its days, and each product's price by id with the name and unit it had then */
export interface CardFacts { cardId?: string, validFrom: string, validTo: string, prices: Record<string, { name: string, basis?: string, pesewas: number }> }
export interface CardChange { label: string, before: string, after: string }

const days = (c: CardFacts | null) => c ? `${c.validFrom} to ${c.validTo}` : 'none'
const price = (c: CardFacts | null, id: string) => {
  const p = c?.prices[id]
  return p ? [formatCedis(p.pesewas), priceBasisLabel(p.basis ?? '')].filter(Boolean).join(' ') : 'none'
}

/** Every part that differs, in words, the days first; empty when only the note did. `before` is null for a new card */
export function cardChanges(before: CardFacts | null, after: CardFacts): CardChange[] {
  const ids = [...new Set([...Object.keys(before?.prices ?? {}), ...Object.keys(after.prices)])]
  const nameOf = (id: string) => (after.prices[id] ?? before!.prices[id])!.name
  return [
    { label: before ? 'Days' : 'New card', before: days(before), after: days(after) },
    ...ids.map(id => ({ label: nameOf(id), before: price(before, id), after: price(after, id) })).sort((a, b) => a.label.localeCompare(b.label))
  ].filter(c => c.before !== c.after)
}
