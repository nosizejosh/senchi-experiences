import { z } from '../../../../../../shared/app/utils/zod'
import { paystackError } from '../../../../../../payments/server/utils/paystackError'
import { placeOrder, startOrderCheckout } from '../../../../utils/inStayOrders'
import { said, stayOfRequest } from '../../../../utils/inStayRoute'
import { BookingError } from '../../../../utils/submitBooking'

const body = z.object({
  items: z.array(z.object({
    product: z.string().regex(/^[a-z0-9-]{2,80}$/),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).or(z.literal('')),
    people: z.number().int().min(1).max(200)
  }).strict()).min(1).max(12).refine(a => new Set(a.map(i => `${i.product} ${i.date} ${i.time}`)).size === a.length, 'each thing once a time'),
  note: z.string().max(300).optional(),
  idempotencyKey: z.string().uuid(),
  expectedTotalPesewas: z.number().int().positive(),
  /** Keep its places and open no checkout: a gift card pays for it next */
  hold: z.literal(true).optional()
}).strict()

/**
 * POST /api/in-stay/:code/orders — with a phone's pass (#66, D310): places an
 * order and opens its checkout. The request says what, when and for how many;
 * the server prices it, and `expectedTotalPesewas` (what the guest saw) only
 * refuses a price that changed. The same `idempotencyKey` gives the same
 * order. 20 a minute per address. On a stay a company pays for on credit
 * (#723, D336) there is no checkout: `{ order, onCredit: true }`, and it is on
 * the company's bill. With `hold: true` the order is only placed, for a gift
 * card to pay (#724, D337).
 */
export default defineEventHandler(async (event) => {
  const { unit, stay } = await stayOfRequest(event, { key: 'order', max: 20 })
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Something in that order isn\'t right. Look again.' })
  const order = await said(() => placeOrder(unit, stay, parsed.data))
  if (order.onCredit) return { order: order.id, onCredit: true as const, authorizationUrl: null }
  if (parsed.data.hold) return { order: order.id, onCredit: false as const, authorizationUrl: null }
  const base = String(useRuntimeConfig().public.baseURL || process.env.NUXT_APP_URL || '').replace(/\/$/, '')
  try {
    return { order: order.id, onCredit: false as const, ...await startOrderCheckout(unit, stay, order.id, `${base}/in/${unit.code}?paid=1`) }
  }
  catch (e) {
    if (e instanceof BookingError) throw createError({ statusCode: e.statusCode, statusMessage: e.message, data: e.data })
    return paystackError(e)
  }
})
