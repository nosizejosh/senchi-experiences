import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { markedAnswers } from '../../../utils/correctiveActions'

/** GET /api/admin/corrective-actions/answers?conversation= — which answers of one saved chat were marked wrong (#1126). Sys-admins only */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  const id = String(getQuery(event).conversation ?? '')
  if (!/^[0-9a-f-]{36}$/.test(id)) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  return markedAnswers(id)
})
