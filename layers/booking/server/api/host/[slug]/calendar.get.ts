import { z } from 'zod'
import { isIsoDate } from '../../../../../catalogue/shared/utils/quote'
import { requireHostAccess } from '../../../../../catalogue/server/utils/hostCatalogue'
import { ghanaToday } from '../../../../shared/utils/cancel'
import { readStayCalendar } from '../../../utils/stayCalendar'

const query = z.object({ from: z.string().refine(isIsoDate).optional(), days: z.coerce.number().int().min(7).max(62).default(28) })

/** GET /api/host/:slug/calendar?from=&days= — every stay by night, from this site and every channel (#145, D324). The host's members, or a sys-admin; names, never contact details */
export default defineEventHandler(async (event) => {
  const { org, canEdit } = await requireHostAccess(event)
  const q = query.safeParse(getQuery(event))
  if (!q.success) throw createError({ statusCode: 400, statusMessage: 'Ask with from (YYYY-MM-DD) and days (7 to 62)' })
  setHeader(event, 'cache-control', 'private, no-store')
  return { canEdit, today: ghanaToday(), ...await readStayCalendar(org.id, q.data.from ?? ghanaToday(), q.data.days) }
})
