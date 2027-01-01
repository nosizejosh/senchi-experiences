import { and, eq, ne } from 'drizzle-orm'
import { booking, bookingLine, pipelineQuote } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { stopsOfLines, tripsOfLines } from '../../../booking/server/utils/moveBooking'
import { planDay } from '../../../catalogue/server/utils/planQuote'
import type { QuoteFigures } from '../../shared/utils/salesDesk'
import type { QuoteAbout } from '../lib/salesDeskWork'

/**
 * A request priced by the quote engine as it stands now (#1096, D472): the one
 * place a draft's figures come from, when it is written, when somebody says
 * yes, and when it is copied. The company's own rate card counts, as it does
 * when the booking is priced (D414).
 */
export type Priced = { code: string, about: QuoteAbout, figures: QuoteFigures } | { code: string | null, cant: string, /** There is nothing left to quote */ over?: true }

export async function priceRequest(bookingId: string, leadId: string): Promise<Priced> {
  const db = getAdminDB()
  const [b] = await db.select().from(booking).where(eq(booking.id, bookingId)).limit(1)
  if (!b) return { code: null, cant: 'The booking isn\'t there any more.', over: true }
  // Linked to somebody else since, or to nobody: its price, maybe at another company's rates, isn't this lead's
  if (!await db.$count(pipelineQuote, and(eq(pipelineQuote.bookingId, b.id), eq(pipelineQuote.leadId, leadId)))) return { code: b.code, cant: `${b.code} isn't linked to this lead any more.`, over: true }
  if (b.status !== 'requested') return { code: b.code, cant: b.quotedAt ? `${b.code} was quoted on its own page, which gave them the price.` : `${b.code} is ${b.status.replace(/_/g, ' ')}, so there is nothing to quote.`, over: true }
  const byHand = (why: string) => ({ code: b.code, cant: `${why} A person has to price ${b.code} on its page.` })
  if (b.discountPesewas) return byHand('It has a discount on it.')
  const lines = await db.select().from(bookingLine).where(and(eq(bookingLine.bookingId, b.id), ne(bookingLine.status, 'cancelled')))
  if (!lines.length) return byHand('It has no stops.')
  let day
  try {
    day = await planDay({ theme: b.themeSlug, date: b.onDate, guests: b.guests, nights: b.nights ?? undefined, stops: stopsOfLines(lines, b.guests) }, { bookingId: b.id }, { exists: true, trips: tripsOfLines(lines), agreed: b.corporateAccountId ? { accountId: b.corporateAccountId, organizationId: b.organizationId, onDate: b.onDate } : null })
  }
  catch (e) {
    const x = e as { statusCode?: number, statusMessage?: string }
    // Ours to mend, not an answer about the trip
    if (!x.statusCode || x.statusCode >= 500) throw e
    return byHand(`The quote engine can't price it: ${x.statusMessage ?? 'it refused.'}`)
  }
  const q = day.quote
  if (q.totalPesewas == null) return byHand(`No price is known for ${q.lines.filter(l => l.amountPesewas == null).map(l => l.label).join(', ') || 'one of its stops'}.`)
  const shut = q.lines.find(l => l.availability === 'closed' || l.availability === 'full' || l.availability === 'too_short' || l.soldOut)
  if (shut) return byHand(`${shut.label} can't be had on ${q.date} as it stands.`)
  return {
    code: b.code,
    about: { occasion: b.themeSlug, date: b.onDate, guests: b.guests, nights: b.nights, stops: q.lines.map(l => ({ product: l.product, name: l.label })) },
    figures: { total: q.totalPesewas, perPerson: q.perPersonPesewas ?? null, payNow: q.depositPesewas ?? null, balance: q.balancePesewas ?? null, balanceDue: q.balanceDueDate ?? null, date: b.onDate, guests: b.guests }
  }
}
