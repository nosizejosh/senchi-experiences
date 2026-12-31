import { z } from '../../../../../../shared/app/utils/zod'
import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { putLeadBack } from '../../../../utils/atlasDiscovery'

/** POST /api/admin/atlas-leads/:id/back — a no taken back: it waits again (#1111). Sys-admins */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  const id = z.uuid().safeParse(getRouterParam(event, 'id'))
  if (!id.success) throw createError({ statusCode: 404, statusMessage: 'No such lead' })
  return await putLeadBack(me.id, id.data)
})
