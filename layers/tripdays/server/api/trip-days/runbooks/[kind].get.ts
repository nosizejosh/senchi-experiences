import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { requireDuty } from '../../../utils/dutyRoster'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { TRIP_DAY_RULES } from '../../../../shared/utils/tripDayRules'
import { isRunbookKind, runbookHistory } from '../../../utils/runbookStore'

/** GET /api/trip-days/runbooks/:kind — a runbook, or `emergency` for the numbers, with every version it has had, the newest first (#1113, D476). Sys-admins and the duty roster */
export default defineEventHandler(async (event) => {
  const me = await requireDuty(event)
  const kind = String(getRouterParam(event, 'kind'))
  if (!isRunbookKind(kind)) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  setHeader(event, 'cache-control', 'private, no-store')
  return { kind, canEdit: isSystemAdmin((me as { role?: string | null }).role), numberDays: (await rulesNow(TRIP_DAY_RULES)).numberDays, versions: await runbookHistory(kind) }
})
