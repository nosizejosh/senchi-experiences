import { z } from '../../../../../../shared/app/utils/zod'
import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { acceptLead } from '../../../../utils/atlasDiscovery'

const body = z.object({ name: z.string().max(400), category: z.string().max(40), areaId: z.uuid().nullable() }).strict()

/** POST /api/admin/atlas-leads/:id/accept { name, category, areaId } — yes: it is in the atlas, only heard of, until somebody finds it (#1111, D499). 409 when it is there already or was answered. Sys-admins */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  const id = z.uuid().safeParse(getRouterParam(event, 'id'))
  const input = body.safeParse(await readBody(event).catch(() => null))
  if (!id.success) throw createError({ statusCode: 404, statusMessage: 'No such lead' })
  if (!input.success) throw createError({ statusCode: 400, statusMessage: 'Give it a name and say what it is.' })
  return await acceptLead(me.id, id.data, input.data)
})
