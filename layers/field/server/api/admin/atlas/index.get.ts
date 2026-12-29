import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { atlasOffice } from '../../../utils/atlas'

/** GET /api/admin/atlas — every entry, the grid of areas by kind against R23, and what might be the same twice (#1109, D453, D454). Says whether an entry has a contact, never what it is. Sys-admins */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return await atlasOffice()
})
