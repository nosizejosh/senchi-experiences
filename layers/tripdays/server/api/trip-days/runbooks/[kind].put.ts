import { z } from '../../../../../shared/app/utils/zod'
import { requireMoneyAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { STEP_OPENS } from '../../../../shared/utils/runbooks'
import { accraDay } from '../../../utils/dayStops'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { TRIP_DAY_RULES } from '../../../../shared/utils/tripDayRules'
import { isRunbookKind, runbookHistory, saveRunbook } from '../../../utils/runbookStore'

const day = z.iso.date().nullable()
const runbook = z.object({ steps: z.array(z.object({ id: z.string().max(40), text: z.string().max(600), opens: z.enum(STEP_OPENS).nullable() })).max(30), message: z.string().max(1000) })
const emergency = z.object({
  numbers: z.array(z.object({ name: z.string().max(200), number: z.string().max(40), rungOn: day })).max(30),
  hospitals: z.array(z.object({ name: z.string().max(200), address: z.string().max(300), lat: z.number().nullable(), lng: z.number().nullable(), number: z.string().max(40).nullable(), rungOn: day })).max(40)
})
const body = z.object({ content: z.unknown(), reason: z.string().max(600), basedOn: z.number().int().min(0) })

/** PUT /api/trip-days/runbooks/:kind — the next version of a runbook or of the emergency numbers (#1113, D476): { content, reason, basedOn }. People act on it in an emergency, so sys-admins with two-step sign-in; 409 when somebody changed it since */
export default defineEventHandler(async (event) => {
  const me = await requireMoneyAdmin(event)
  const kind = String(getRouterParam(event, 'kind'))
  if (!isRunbookKind(kind)) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const b = body.safeParse(await readBody(event).catch(() => null))
  const content = b.success ? (kind === 'emergency' ? emergency : runbook).safeParse(b.data.content) : null
  if (!b.success || !content?.success) throw createError({ statusCode: 400, statusMessage: 'Send the whole runbook, and why it changes.' })
  await saveRunbook(kind, content.data, { reason: b.data.reason, basedOn: b.data.basedOn, by: me.id, today: accraDay() })
  return { kind, canEdit: true, numberDays: (await rulesNow(TRIP_DAY_RULES)).numberDays, versions: await runbookHistory(kind) }
})
