import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { getAuthSession } from '~~/server/utils/auth'
import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { PLAN_REQUEST_HELP } from '../../../../catalogue/server/utils/planQuote'
import { BookingError, submitBody, submitBooking } from '../../utils/submitBooking'
import { bookingView } from '../../utils/bookingView'
import { bookingToken } from '../../utils/bookingLink'

/**
 * POST /api/bookings — public by design once booking opens (#35, D32).
 * Body: the quote request ({ theme, date, guests, nights?, stops? }) plus
 * { idempotencyKey, contact: { name, phone?, email? }, acceptTerms: true,
 * times?, expectedTotalPesewas?, code?, attribution? }. `code` is an offer
 * code and `attribution` the { source, medium, campaign } tags the phone kept
 * (#275, D100); the answer's `promo` says whether the code came off. The
 * server prices it again (D39, D41):
 * nothing the request says sets an amount. Answers 201 with the booking and
 * a signed token for its page; a retry with the same key answers 200 with
 * the same booking. 409 when part of the day is closed or just filled up.
 *
 * Until NUXT_PUBLIC_BOOKING_OPEN=true only a signed-in sys-admin may submit,
 * so staging can be tested before guests can book. Rate-limited per address.
 * Contact details are stored on the booking and never logged.
 */
export default defineEventHandler(async (event) => {
  const session = await getAuthSession(event).catch(() => null)
  const admin = !!session?.user && isSystemAdmin((session.user as { role?: string }).role)
  if (!useRuntimeConfig().public.bookingOpen && !admin) {
    throw createError({ statusCode: 403, statusMessage: `Booking opens in ${useRuntimeConfig().public.bookingOpensText}.` })
  }
  if (!allowRequest(`booking:${clientIp(event)}`, 20, 60_000)) {
    throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  }
  const parsed = submitBody.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) {
    const path = parsed.error.issues[0]?.path[0]
    const msg = path === 'contact' ? 'Give your name and a phone number or email.'
      : path === 'acceptTerms' ? 'Agree to the booking terms to book.'
        : path === 'idempotencyKey' ? 'Missing booking key. Reload the page and try again.'
          : PLAN_REQUEST_HELP
    throw createError({ statusCode: 400, statusMessage: msg })
  }

  try {
    const r = await submitBooking(parsed.data, { via: admin ? 'admin' : 'guest', userId: admin ? session!.user.id : undefined })
    const view = (await bookingView(r.bookingId))!
    setHeader(event, 'cache-control', 'no-store')
    setResponseStatus(event, r.created ? 201 : 200)
    return { ...view, token: bookingToken(r.bookingId, view.date), priceChanged: r.priceChanged, promo: r.promo ?? (view.promoCode ? { code: view.promoCode, applied: true, discountPesewas: view.discountPesewas, message: null } : null) }
  }
  catch (err) {
    if (err instanceof BookingError) throw createError({ statusCode: err.statusCode, statusMessage: err.message, data: err.data })
    throw err
  }
})
