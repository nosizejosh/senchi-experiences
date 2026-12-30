import { z } from '../../../../../../shared/app/utils/zod'
import { routeId } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { VERIFY_LIMITS } from '../../../../../shared/utils/verify'
import { sendBack } from '../../../../utils/verify'

/** POST /api/admin/verify/:id/back — sent back to its scout outside a check, with why: they said no since, or something changed after it passed */
const body = z.object({ note: z.string().max(VERIFY_LIMITS.note) }).strict()
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  const input = body.safeParse(await readBody(event).catch(() => null))
  if (!input.success) throw createError({ statusCode: 400, statusMessage: 'One of those answers can\'t be read. Reload the page and try again.' })
  return await sendBack(me.id, routeId(event), input.data.note)
})
