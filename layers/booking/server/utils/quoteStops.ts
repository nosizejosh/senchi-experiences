import type { booking, bookingLine } from '~~/server/database/schema'
import { planDay } from '../../../catalogue/server/utils/planQuote'
import { lineStatus } from '../../shared/utils/holds'
import { BookingError } from './submitBooking'

/** A booking line ready to insert, but for the booking, the host and its place in the list */
export type NewStop = Omit<typeof bookingLine.$inferInsert, 'organizationId' | 'bookingId' | 'sortOrder'> & { productSlug: string, label: string }

/**
 * Lays out stops a host adds to a request or a quote (#376, D144) exactly as
 * a guest's would be: the quote engine places each on its day of the trip
 * and counts its units and catalogue price for the group (D35, D39); the
 * line copies the product's own terms and the partner's rate like submit
 * (D75, D124). Only the host's own published products can be added.
 */
export async function stopLines(b: typeof booking.$inferSelect, add: Array<{ product: string, day?: number }>): Promise<NewStop[]> {
  const nights = b.nights ?? 0
  const late = add.filter(a => (a.day ?? 0) > nights)
  if (late.length) throw new BookingError(400, `This trip runs ${nights ? `days 0 to ${nights}` : 'one day'}: pick a day inside it.`)
  const plan = await planDay({
    theme: b.themeSlug,
    date: b.onDate,
    guests: b.guests,
    nights: b.nights ?? undefined,
    stops: add.map(a => ({ product: a.product, day: a.day ?? 0 }))
  }, {}, { exists: true })
  return plan.quote.lines.map((l) => {
    const p = plan.products.get(l.product)
    // Its price is for where it goes, which nobody can say here yet (#1121, D531): without it the owner would be owed the least
    if (p?.tripPriced) throw new BookingError(400, `${l.label} is priced by where it goes, so it can't be added here. The guest adds it with its places.`)
    if (!p || p.organizationId !== b.organizationId) throw new BookingError(400, `${l.label} isn't in your published catalogue, so it can't be added.`)
    // A stay needs its nights inside the trip (a day out has none); a closed or full day is the host's to arrange, so it's allowed
    if (l.availability === 'too_short') throw new BookingError(400, `${l.label} needs at least ${l.minNights ?? 1} ${l.minNights === 1 ? 'night' : 'nights'} inside this trip.`)
    const stop = plan.stops.find(s => s.product === l.product)
    const mode = (stop?.bookingMode ?? p.bookingMode) as 'instant' | 'on_request' | 'quote'
    // A departure with no places left is the host's to arrange like a closed one, and partners hear of it as before (#734)
    const status = lineStatus(l.availability === 'full' && l.kind !== 'stay_night' ? { ...l, availability: 'open' } : l, mode)
    return {
      productId: p.id,
      supplierOrganizationId: p.supplierOrganizationId,
      productSlug: l.product,
      label: l.label,
      priceBasis: p.priceBasis,
      bookingMode: mode,
      day: l.day,
      onDate: l.date,
      // Staff add a stop for everyone; one taken off and added back takes its old line, share and all, unless it says so (#829)
      guests: null,
      startTime: '',
      units: l.units,
      unitLabel: l.unitLabel || null,
      unitPricePesewas: l.unitPricePesewas,
      amountPesewas: l.amountPesewas,
      nightRates: l.nightRates ?? null,
      // As submit sets it on a guest's request; saving the quote then marks every line quoted
      status,
      asked: status === 'requested',
      refundTiers: p.ownTerms ?? null,
      unitNetPesewas: p.unitNetPesewas ?? null,
      netPesewas: p.netPesewas ?? null,
      partnerTerms: p.partnerTerms ?? null
    }
  })
}
