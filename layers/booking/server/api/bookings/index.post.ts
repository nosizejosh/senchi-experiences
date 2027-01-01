import { and, eq } from 'drizzle-orm'
import { member } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { onTheTeam } from '~~/server/utils/teamGate'
import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { getAuthSession } from '~~/server/utils/auth'
import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { PLAN_REQUEST_HELP } from '../../../../catalogue/server/utils/planQuote'
import { BookingError, submitBody, submitBooking } from '../../utils/submitBooking'
import { bookingView } from '../../utils/bookingView'
import { bookingToken } from '../../utils/bookingLink'
import { linkKeep } from '../../utils/retentionPeriods'
import { loadGroup, memberOf } from '../../../../groups/server/utils/groupData'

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
 * With `group` (#101, D177), an organiser of that shared plan (by the
 * `x-group-member` token) books the plan the server keeps, and the booking
 * is linked to the group so its members can pay their shares; a group
 * books one plan at a time (409 while one is live). The plan's wishes for the
 * host go with it (#868).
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

  // Somebody from a team books for a guest, who is the only one who can answer the box for offers (#1331, D542)
  if (session?.user && parsed.data.offers) {
    const [team] = await getAdminDB().select({ id: member.id }).from(member).where(and(eq(member.userId, session.user.id), onTheTeam)).limit(1)
    if (team) parsed.data.offers = undefined
  }

  // From a shared plan (#101, D177): only an organiser of the group, by the token on their phone; the trip is
  // the plan the server keeps, so the booking prices the same day the group sees, with the list's counts (D176)
  let body = parsed.data
  let group: { planId: string, memberId: string } | undefined
  if (body.group) {
    const g = await loadGroup(body.group)
    const me = await memberOf(event, g.id)
    if (!me || me.role !== 'organiser') throw createError({ statusCode: 403, statusMessage: 'Only an organiser of the group can book its plan.' })
    const p = g.plan
    // A pick-up's flights never go on the shared plan (D231); the organiser gives them now, on their own booking (#540, D262)
    const arrivalsOf = new Map((body.stops ?? []).flatMap(s => typeof s !== 'string' && s.arrivals ? [[s.product, s.arrivals] as const] : []))
    // A group's plan is priced as the group sees it: never through a company's link (#585, D256)
    // Its wishes for the host are the plan's too (#868): submitBooking() reads them as it locks the plan, never the page's
    body = { ...body, wishes: undefined, company: undefined, theme: p.theme, date: p.date, guests: p.guests, ...(p.nights ? { nights: p.nights } : { nights: undefined }), stops: p.stops.map(s => (s.day || s.guests || arrivalsOf.has(s.product)) ? { product: s.product, ...(s.day ? { day: s.day } : {}), ...(s.guests ? { guests: s.guests } : {}), ...(arrivalsOf.has(s.product) ? { arrivals: arrivalsOf.get(s.product) } : {}) } : s.product) }
    group = { planId: g.id, memberId: me.id }
  }

  try {
    const r = await submitBooking(body, { via: admin ? 'admin' : 'guest', userId: admin ? session!.user.id : undefined, group, address: clientIp(event) })
    const view = (await bookingView(r.bookingId))!
    setHeader(event, 'cache-control', 'no-store')
    setResponseStatus(event, r.created ? 201 : 200)
    return { ...view, token: bookingToken(r.bookingId, view.date, await linkKeep()), priceChanged: r.priceChanged, promo: r.promo ?? (view.promoCode ? { code: view.promoCode, applied: true, discountPesewas: view.discountPesewas, message: null } : null) }
  }
  catch (err) {
    if (err instanceof BookingError) throw createError({ statusCode: err.statusCode, statusMessage: err.message, data: err.data })
    throw err
  }
})
