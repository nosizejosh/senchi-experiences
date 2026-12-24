import { z } from '../../../../../shared/app/utils/zod'
import { allowRequest } from '~~/server/utils/rateLimit'
import { isBookingCode } from '../../../../shared/utils/holds'
import { openStay } from '../../../utils/inStayOrders'
import { said, stayUnitOf } from '../../../utils/inStayRoute'

const body = z.object({
  booking: z.string().max(20).transform(s => s.trim().toUpperCase()).refine(isBookingCode),
  token: z.string().min(10).max(200).optional(),
  last4: z.string().regex(/^\d{4}$/).optional()
}).strict().refine(b => !!b.token !== !!b.last4)

/**
 * POST /api/in-stay/:code/open — public (#66, D309): a phone in the flat gets
 * its pass, with the booking's own link (the phone that booked) or its code
 * and the last four digits of the phone that booked. Only for a booking
 * staying in this flat today; one answer (404) for every mismatch. 10 a
 * minute per address; four digits can't be guessed: 10 tries an hour per
 * booking code and 40 per flat, whoever asks.
 */
export default defineEventHandler(async (event) => {
  const unit = await stayUnitOf(event, { key: 'open', max: 10 })
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Give the booking code, like SNCH-7KQ2MD, and the last four digits of the phone that booked.' })
  const { booking, token, last4 } = parsed.data
  if (last4 && (!allowRequest(`in-stay-try:${booking}`, 10, 3_600_000) || !allowRequest(`in-stay-try-unit:${unit.id}`, 40, 3_600_000))) {
    throw createError({ statusCode: 429, statusMessage: 'Too many tries. Wait an hour, or ask a person.' })
  }
  return await said(() => openStay(unit, token ? { booking, token } : { booking, last4: last4! }))
})
