import { paystackError } from '../../../../../../../payments/server/utils/paystackError'
import { startOrderCheckout } from '../../../../../utils/inStayOrders'
import { stayOfRequest } from '../../../../../utils/inStayRoute'
import { BookingError } from '../../../../../utils/submitBooking'

/**
 * POST /api/in-stay/:code/orders/:id/pay — with a phone's pass (#66, D285):
 * opens the checkout of an order still waiting to be paid. The amount is the
 * order's own; the body is ignored. 20 a minute per address.
 */
export default defineEventHandler(async (event) => {
  const { unit, stay } = await stayOfRequest(event, { key: 'pay', max: 20 })
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!/^[0-9a-f-]{36}$/.test(id)) throw createError({ statusCode: 404, statusMessage: 'Order not found' })
  const base = String(useRuntimeConfig().public.baseURL || process.env.NUXT_APP_URL || '').replace(/\/$/, '')
  try {
    return await startOrderCheckout(unit, stay, id, `${base}/in/${unit.code}?paid=1`)
  }
  catch (e) {
    if (e instanceof BookingError) throw createError({ statusCode: e.statusCode, statusMessage: e.message })
    return paystackError(e)
  }
})
