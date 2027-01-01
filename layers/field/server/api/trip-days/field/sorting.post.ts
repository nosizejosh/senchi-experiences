import { usePgBoss } from '~~/server/plugins/pgboss'
import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { z } from '../../../../../shared/app/utils/zod'
import { FIELD_WEEK_QUEUE, readSorting, sortingOn } from '../../../utils/fieldReportWeek'

/** POST /api/trip-days/field/sorting — { do: 'sort' } sorts the last seven days' reports again, by Monday's own job, in its turn (202 with its id); { do: 'read', madeAt } says somebody read the one they were shown (#1328). Sys-admins only */
const body = z.discriminatedUnion('do', [z.object({ do: z.literal('sort') }), z.object({ do: z.literal('read'), madeAt: z.iso.datetime() })])
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Say whether to sort them or that you have read them.' })
  if (b.data.do === 'read') {
    await readSorting(b.data.madeAt, me.id)
    return { read: true }
  }
  if (!await sortingOn()) throw createError({ statusCode: 409, statusMessage: 'Sorting reports is switched off, in System → Scouts.' })
  const job = await (await usePgBoss()).send(FIELD_WEEK_QUEUE, { byHand: true })
  setResponseStatus(event, 202)
  return { job }
})
