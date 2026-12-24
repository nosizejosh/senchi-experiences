import { z } from '../../../../../shared/app/utils/zod'
import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { GROUP_CODE } from '../../../../shared/utils/groupPlan'
import { loadGroup, memberOf, notFound } from '../../../utils/groupData'
import { BookingError } from '../../../../../booking/server/utils/submitBooking'
import { startCheckout } from '../../../../../booking/server/utils/startCheckout'
import { startChangeCheckout } from '../../../../../booking/server/utils/weatherChanges'
import { payerFor } from '../../../../../booking/server/utils/splitPayment'
import { paystackError } from '../../../../../payments/server/utils/paystackError'

const body = z.object({ change: z.string().uuid().optional() })

/**
 * POST /api/groups/:code/pay — a member pays their own share of the group's
 * split booking (#101, D177), by their token in `x-group-member`. A one-way
 * door (money, D88). The body sets nothing: the amount is what's left of
 * their share, worked out by `startCheckout()` from the booking (D35), with
 * their own reference `<code>-P<n>-<attempt>`. A second tap within 30 minutes
 * reuses the same checkout. Paystack sends them back to the group page,
 * which asks the server to check (`?check=1`); only the server marks
 * anything paid. 401 without a token, 404 when they have no share, 409 when
 * there's nothing to pay or the time ran out. With `change`, their part of a
 * weather change the group is paying (#642, D288), set by the server too. 20 a minute per address.
 */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`group-pay:${clientIp(event)}`, 20, 60_000)) throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  const code = String(getRouterParam(event, 'code') ?? '')
  if (!GROUP_CODE.test(code)) throw notFound()
  const g = await loadGroup(code)
  const me = await memberOf(event, g.id)
  if (!me) throw createError({ statusCode: 401, statusMessage: 'Join the plan first.' })
  const asked = body.safeParse(await readBody(event).catch(() => null) ?? {})
  if (!asked.success) throw createError({ statusCode: 400, statusMessage: 'Say which change, or nothing for your share.' })
  const mine = await payerFor(g.id, me.id)
  if (!mine || !mine.booking.split) throw createError({ statusCode: 404, statusMessage: 'You don\'t have a share to pay on this booking.' })
  const base = String(useRuntimeConfig().public.baseURL || process.env.NUXT_APP_URL || '').replace(/\/$/, '')
  setHeader(event, 'cache-control', 'no-store')
  try {
    const back = `${base}/g/${code}?paid=1`
    const r = asked.data.change ? await startChangeCheckout(mine.booking.code, asked.data.change, back, { payer: mine.payer.number }) : await startCheckout(mine.booking.code, { payer: mine.payer.number, callbackUrl: back })
    return { authorizationUrl: r.authorizationUrl, amountPesewas: r.amountPesewas, reference: r.reference, reused: r.reused }
  }
  catch (err) {
    if (err instanceof BookingError) throw createError({ statusCode: err.statusCode, statusMessage: err.message })
    return paystackError(err)
  }
})
