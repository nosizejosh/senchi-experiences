import { z } from '../../../../../../shared/app/utils/zod'
import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { dropLeadPage } from '../../../../utils/atlasDiscovery'

/** DELETE /api/admin/atlas-leads/pages/:id — takes a page off the list, its words with it; the leads it gave stay (#1111). Sys-admins */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  const id = z.uuid().safeParse(getRouterParam(event, 'id'))
  if (!id.success) throw createError({ statusCode: 404, statusMessage: 'No such page' })
  return await dropLeadPage(me.id, id.data)
})
