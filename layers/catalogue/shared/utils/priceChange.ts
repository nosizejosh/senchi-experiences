/**
 * What counts as changing a product's price (#710, D267, D326). A save that
 * does asks for two-step sign-in, a reason and the version read, and is kept
 * in the product's price history; any other save asks for neither. Pure: the
 * page asks for the reason by the same rule the server refuses by.
 */
import { formatCedis } from './money'

/** What the price is worked out from, and what it comes to */
export interface PriceFacts {
  status: string
  netRatePesewas: number | null
  publicPricePesewas: number | null
  markupPercent: number
  priceBasis: string
  weekendRatePesewas: number | null
  peakRatePesewas: number | null
  weekendNights: number[]
  peakDates: { from: string, to: string, name: string }[]
  /** By the trip, from its owner's cars (#1121, D531); a price kept from before there were any says nothing */
  tripPriced?: boolean
  guestPricePesewas: number | null
  weekendGuestPricePesewas: number | null
  peakGuestPricePesewas: number | null
}
export type PriceSnapshot = Omit<PriceFacts, 'status'>
export interface PriceChange { field: string, label: string, before: string, after: string }

const BASIS: Record<string, string> = { per_person: 'per person', group: 'per group', car: 'per car', night: 'per night' }
const NIGHTS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const money = (v: number | null) => formatCedis(v) ?? 'none'

/** Each part of a price in words; the nights and dates count only while there is a rate for them */
const FIELDS: { key: keyof PriceSnapshot, label: string, words: (p: PriceSnapshot) => string }[] = [
  { key: 'netRatePesewas', label: 'Partner\'s net rate', words: p => money(p.netRatePesewas) },
  { key: 'publicPricePesewas', label: 'Partner\'s public price', words: p => money(p.publicPricePesewas) },
  { key: 'markupPercent', label: 'Markup', words: p => `${p.markupPercent}%` },
  { key: 'priceBasis', label: 'Priced', words: p => BASIS[p.priceBasis] ?? p.priceBasis },
  { key: 'weekendRatePesewas', label: 'Weekend rate', words: p => money(p.weekendRatePesewas) },
  { key: 'weekendNights', label: 'Weekend nights', words: p => p.weekendRatePesewas == null ? 'none' : [...p.weekendNights].sort().map(d => NIGHTS[d]).join(', ') },
  { key: 'peakRatePesewas', label: 'Peak rate', words: p => money(p.peakRatePesewas) },
  { key: 'peakDates', label: 'Peak dates', words: p => p.peakRatePesewas == null || !p.peakDates.length ? 'none' : p.peakDates.map(d => `${d.name} ${d.from} to ${d.to}`).join('; ') },
  { key: 'tripPriced', label: 'Priced by the trip', words: p => p.tripPriced ? 'yes' : 'no' },
  // What guests pay, last: worked out from the rest, Paystack's fee and the agreement
  { key: 'guestPricePesewas', label: 'Guest price', words: p => money(p.guestPricePesewas) },
  { key: 'weekendGuestPricePesewas', label: 'Weekend guest price', words: p => money(p.weekendGuestPricePesewas) },
  { key: 'peakGuestPricePesewas', label: 'Peak guest price', words: p => money(p.peakGuestPricePesewas) }
]

export function priceSnapshot(p: PriceSnapshot): PriceSnapshot {
  return Object.fromEntries(FIELDS.map(f => [f.key, p[f.key]])) as unknown as PriceSnapshot
}

/** Every part that differs, in words; empty when the price is the same */
export function priceChanges(before: PriceSnapshot, after: PriceSnapshot): PriceChange[] {
  return FIELDS.map(f => ({ field: f.key as string, label: f.label, before: f.words(before), after: f.words(after) })).filter(c => c.before !== c.after)
}

/** Something a person sets the price with changed, rather than only what it comes to */
export const priceInputsChanged = (before: PriceSnapshot, after: PriceSnapshot) => priceChanges(before, after).some(c => !c.field.endsWith('uestPricePesewas'))

/** A draft that never had a price: giving it its first isn't changing one */
const firstPrice = (p: PriceFacts) => p.status === 'draft' && p.guestPricePesewas == null

/**
 * The changes a save must give a reason for; empty when it needs none.
 * `onCards`: a company's rate card prices it. The card keeps an amount and the
 * product says what it is for, so a new unit changes the agreed price too,
 * whatever guests have seen (#920, D411).
 */
export const pricesToExplain = (before: PriceFacts, after: PriceSnapshot, onCards = false): PriceChange[] =>
  firstPrice(before) && !(onCards && before.priceBasis !== after.priceBasis) ? [] : priceChanges(before, after)
