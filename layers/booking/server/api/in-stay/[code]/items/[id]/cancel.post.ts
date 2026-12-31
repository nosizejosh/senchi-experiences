import { z } from '../../../../../../../shared/app/utils/zod'
import { guestCancel } from '../../../../../utils/inStayHost'
import { said, stayOfRequest } from '../../../../../utils/inStayRoute'

/**
 * POST /api/in-stay/:code/items/:id/cancel — with a phone's pass (#724, D338):
 * the guest cancels one thing they ordered, inside the window its order was
 * placed with (the host's rule). Exactly its price goes back to what paid it,
 * once; { confirm: true } only. Another stay's or flat's is 404, too late 409.
 * 20 a minute per address.
 */
export default defineEventHandler(async (event) => {
  const { unit, stay } = await stayOfRequest(event, { key: 'change', max: 20 })
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!/^[0-9a-f-]{36}$/.test(id)) throw createError({ statusCode: 404, statusMessage: 'Order not found' })
  if (!z.object({ confirm: z.literal(true) }).strict().safeParse(await readBody(event).catch(() => null)).success) throw createError({ statusCode: 400, statusMessage: 'Confirm that you want to cancel it.' })
  return await said(() => guestCancel(stay, unit.id, id))
})
