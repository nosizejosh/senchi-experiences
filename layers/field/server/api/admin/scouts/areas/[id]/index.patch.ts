import { z } from '../../../../../../../shared/app/utils/zod'
import { routeId } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { requireSysAdmin } from '../../../../../../../payments/server/utils/requireSysAdmin'
import { changeArea } from '../../../../../utils/scoutOffice'

/** PATCH /api/admin/scouts/areas/:id — a sys-admin changes an area, closes it or opens it again (#1102, D442) */
const body = z.object({ name: z.string().max(400).optional(), lat: z.number().optional(), lng: z.number().optional(), radiusMetres: z.number().optional(), open: z.boolean().optional() }).strict()
export default defineEventHandler(async (event) => {
  const user = await requireSysAdmin(event)
  const input = body.safeParse(await readBody(event).catch(() => null))
  if (!input.success) throw createError({ statusCode: 400, statusMessage: 'Check the area and try again.' })
  return await changeArea(user.id, routeId(event), input.data)
})
