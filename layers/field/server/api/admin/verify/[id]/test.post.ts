import { z } from '../../../../../../shared/app/utils/zod'
import { routeId } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { CHECKLIST, VERIFY_LIMITS } from '../../../../../shared/utils/verify'
import { recordTest } from '../../../../utils/verify'

/** POST /api/admin/verify/:id/test — the checklist, written down after the test: it passes, or goes back to its scout with why */
const body = z.object({
  on: z.string().max(10), tester: z.uuid(), note: z.string().max(VERIFY_LIMITS.note).nullish(), back: z.string().max(VERIFY_LIMITS.note).nullish(),
  answers: z.partialRecord(z.enum(CHECKLIST.map(i => i.key)), z.enum(['yes', 'no', 'na']))
}).strict()
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  const input = body.safeParse(await readBody(event).catch(() => null))
  if (!input.success) throw createError({ statusCode: 400, statusMessage: 'One of those answers can\'t be read. Reload the page and try again.' })
  return await recordTest(me.id, routeId(event), input.data)
})
