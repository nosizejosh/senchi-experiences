import { z } from '../../../../../../shared/app/utils/zod'
import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { openArea } from '../../../../utils/scoutOffice'

/** POST /api/admin/scouts/areas — a sys-admin opens an area: a name, a pin and a radius (#1102, D442) */
const body = z.object({ name: z.string().max(400), lat: z.number(), lng: z.number(), radiusMetres: z.number() }).strict()
export default defineEventHandler(async (event) => {
  const user = await requireSysAdmin(event)
  const input = body.safeParse(await readBody(event).catch(() => null))
  if (!input.success) throw createError({ statusCode: 400, statusMessage: 'Give the area a name, a pin and a radius.' })
  return await openArea(user.id, input.data)
})
