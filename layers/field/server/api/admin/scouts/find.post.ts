import { z } from '../../../../../shared/app/utils/zod'
import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { findProspects } from '../../../utils/scoutOffice'

/** POST /api/admin/scouts/find — any prospect by its name, its contact or their number (#1139), for sys-admins. A POST, so a number never sits in an address */
const body = z.object({ q: z.string().trim().min(2).max(120) }).strict()
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  const input = body.safeParse(await readBody(event).catch(() => null))
  if (!input.success) throw createError({ statusCode: 400, statusMessage: 'Type at least 2 letters of a name, or a phone number.' })
  setHeader(event, 'cache-control', 'private, no-store')
  return await findProspects(input.data.q)
})
