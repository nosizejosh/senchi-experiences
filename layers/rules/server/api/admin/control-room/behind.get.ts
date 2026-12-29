import { z } from '../../../../../shared/app/utils/zod'
import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { realDay } from '../../../../shared/measures/sums'
import { behindFigure, hasBehind } from '../../../utils/controlRoomBehind'

const query = z.object({ measure: z.string().max(60), part: z.string().regex(/^[a-z0-9_.:-]{0,140}$/).default(''), day: z.string().refine(realDay).optional() })

/** GET /api/admin/control-room/behind?measure&part&day — sys-admins only (#1088). The bookings, stops, entries or accounts one figure was worked out from. Bookings by their codes: no guest is named */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  const q = query.safeParse(getQuery(event))
  if (!q.success) throw createError({ statusCode: 400, statusMessage: 'Give a measure, its part and a day' })
  if (!hasBehind(q.data.measure)) throw createError({ statusCode: 404, statusMessage: 'Nothing is listed for that measure' })
  setHeader(event, 'cache-control', 'no-store')
  return behindFigure(q.data.measure, q.data.part, me.id, q.data.day)
})
