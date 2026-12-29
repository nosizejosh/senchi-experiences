import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { endEntry } from '../../../entries/entries'

/** DELETE /api/admin/rule-entries/:id — sys-admins only (#1091). Takes one entry off: it no longer counts, and stays on record */
export default defineEventHandler(async (event) => {
  const user = await requireSysAdmin(event)
  const id = getRouterParam(event, 'id') ?? ''
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw createError({ statusCode: 404, statusMessage: 'No such entry' })
  return endEntry(id, user.id)
})
