import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { entriesPage } from '../../../entries/entries'

/** GET /api/admin/rule-entries — sys-admins only (#1091, D432). Fixed costs, cash and ad spend as entered, by whom and when, and what is missing. `?all=1` lists every balance and day of ad spend, not the newest hundred */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'no-store')
  return entriesPage(getQuery(event).all === '1')
})
