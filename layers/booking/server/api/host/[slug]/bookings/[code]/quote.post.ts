import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { requireHostAccess } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { isBookingCode } from '../../../../../../shared/utils/holds'
import { quoteBody, sendQuote } from '../../../../../utils/sendQuote'
import { BookingError } from '../../../../../utils/submitBooking'
import { booking, bookingLine } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { cardPricesFor } from '../../../../../utils/corporate'
import { cardPrefill } from '../../../../../../shared/utils/corporate'

// A price that differs from the one the stop already had needs a reason (PRD admin table, D104)
const body = quoteBody.extend({
  lines: z.array(z.object({
    product: z.string().regex(/^[a-z0-9-]{2,80}$/),
    amountPesewas: z.number().int().min(0).max(100_000_000),
    reason: z.string().trim().max(200).optional()
  })).min(1).max(20)
})

/**
 * POST /api/host/:slug/bookings/:code/quote — the host's owners and admins,
 * or a sys-admin (#39, D81). Body: { lines: [{ product, amountPesewas,
 * reason? }], validUntil, note? }, a price for every stop. A stop whose
 * price differs from its catalogue price, or from the last quote, needs a
 * reason (3 to 200 characters), audited as booking.price_adjusted with the
 * old and new price (#45, D104). The booking must belong to the host in the
 * address (404 otherwise) and be a request or a quote. Moves no money: the
 * guest pays the deposit through checkout (#36).
 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event, { write: true })
  const code = String(getRouterParam(event, 'code') ?? '').toUpperCase()
  if (!isBookingCode(code)) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Give a price for every stop (pesewas), a valid-until date and, if you like, a note.' })

  // What each stop was priced at before this quote: the last quote, else the company's card price for the
  // group (#63, D223), else the catalogue price for the group
  const before = await getAdminDB().select({ id: booking.id, organizationId: booking.organizationId, corporateAccountId: booking.corporateAccountId, onDate: booking.onDate, guests: booking.guests, nights: booking.nights, status: booking.status, lineStatus: bookingLine.status, product: bookingLine.productSlug, label: bookingLine.label, amountPesewas: bookingLine.amountPesewas, unitPricePesewas: bookingLine.unitPricePesewas, units: bookingLine.units })
    .from(bookingLine).innerJoin(booking, eq(booking.id, bookingLine.bookingId))
    .where(and(eq(booking.code, code), eq(booking.organizationId, access.org.id)))
  // A stop taken off has no price to compare with (#376, D144); added back, its first price needs no reason
  const card = before[0] && ['requested', 'quoted'].includes(before[0].status) ? await cardPricesFor(before[0]) : {}
  // A pick-up's arrivals (#540) are one stop here: their prices added up
  const was = new Map<string, { label: string, pesewas: number | null }>()
  for (const l of before.filter(l => l.lineStatus !== 'cancelled')) {
    const own = cardPrefill(l, card[l.product])
    const prev = was.get(l.product)
    was.set(l.product, { label: l.label, pesewas: prev ? (prev.pesewas == null || own == null ? null : prev.pesewas + own) : own })
  }
  // Only a quote that can still be sent asks for reasons; anything else gets sendQuote's own refusal
  const quotable = before.some(l => l.status === 'requested' || l.status === 'quoted')
  const changed = quotable ? parsed.data.lines.filter(l => { const w = was.get(l.product)?.pesewas; return w != null && w !== l.amountPesewas }) : []
  const unexplained = changed.filter(l => (l.reason ?? '').length < 3)
  if (unexplained.length) {
    throw createError({ statusCode: 400, statusMessage: `Say why the price changed for ${unexplained.map(l => was.get(l.product)!.label).join(', ')}.`, data: { needReason: unexplained.map(l => l.product) } })
  }

  try {
    const result = await sendQuote(code, parsed.data, { userId: access.user.id, organizationId: access.org.id })
    for (const l of changed) {
      await logAuditEvent({ userId: access.user.id, category: 'booking', action: 'booking.price_adjusted', targetType: 'booking', targetId: code, details: JSON.stringify({ product: l.product, fromPesewas: was.get(l.product)!.pesewas, toPesewas: l.amountPesewas, reason: l.reason }) })
    }
    return result
  }
  catch (err) {
    if (err instanceof BookingError) throw createError({ statusCode: err.statusCode, statusMessage: err.message, data: err.data })
    throw err
  }
})
