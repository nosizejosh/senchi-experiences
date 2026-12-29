import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { routeId } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { atlasFields } from '../../../../utils/atlasBody'
import { changeEntry } from '../../../../utils/atlas'

/** PATCH /api/admin/atlas/:id — changes only the answers sent (#1109, D453). Sys-admins */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  const id = routeId(event)
  const input = atlasFields.safeParse(await readBody(event).catch(() => null))
  if (!input.success) throw createError({ statusCode: 400, statusMessage: 'One of those answers can\'t be read. Reload the page and try again.' })
  return await changeEntry(me.id, id, input.data)
})
