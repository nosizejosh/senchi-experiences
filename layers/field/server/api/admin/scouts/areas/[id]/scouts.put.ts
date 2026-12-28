import { z } from '../../../../../../../shared/app/utils/zod'
import { routeId } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { requireSysAdmin } from '../../../../../../../payments/server/utils/requireSysAdmin'
import { setAreaScouts } from '../../../../../utils/scoutOffice'

/** PUT /api/admin/scouts/areas/:id/scouts — who works an area, the whole list (#1102, D442) */
const body = z.object({ scouts: z.array(z.uuid()).max(200) }).strict()
export default defineEventHandler(async (event) => {
  const user = await requireSysAdmin(event)
  const input = body.safeParse(await readBody(event).catch(() => null))
  if (!input.success) throw createError({ statusCode: 400, statusMessage: 'Choose the scouts and try again.' })
  return await setAreaScouts(user.id, routeId(event), input.data.scouts)
})
