import { z } from '../../../../../../../shared/app/utils/zod'
import { guestMove } from '../../../../../utils/inStayHost'
import { said, stayOfRequest } from '../../../../../utils/inStayRoute'

const body = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).or(z.literal('')) }).strict()

/**
 * POST /api/in-stay/:code/items/:id/move — with a phone's pass (#724, D338):
 * the guest moves one thing they ordered to another time the menu offers it
 * for, at the price they paid. Another stay's or flat's is 404; too late, or
 * a time that has gone, 409. 20 a minute per address.
 */
export default defineEventHandler(async (event) => {
  const { unit, stay } = await stayOfRequest(event, { key: 'change', max: 20 })
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!/^[0-9a-f-]{36}$/.test(id)) throw createError({ statusCode: 404, statusMessage: 'Order not found' })
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Choose a day and a time.' })
  return await said(() => guestMove(stay, unit, id, parsed.data))
})
