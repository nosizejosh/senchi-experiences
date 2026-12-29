import { z } from '../../../../../shared/app/utils/zod'
import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { realDay } from '../../../../shared/measures/sums'
import { controlRoomWeek } from '../../../utils/controlRoom'

const query = z.object({ day: z.string().refine(realDay).optional() })

/** GET /api/admin/control-room/week?day — sys-admins only (#1088). The last week that had ended by `day`, in statuses, with what changed since the week before. The ops API (#1092) reads the same function */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  const q = query.safeParse(getQuery(event))
  if (!q.success) throw createError({ statusCode: 400, statusMessage: 'Give day as YYYY-MM-DD' })
  setHeader(event, 'cache-control', 'no-store')
  return controlRoomWeek(q.data.day)
})
