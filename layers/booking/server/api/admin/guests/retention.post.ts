import { z } from '../../../../../shared/app/utils/zod'
import { requireMoneyAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { retentionSweep } from '../../../utils/guestData'

const body = z.object({ confirm: z.literal(true) })

/**
 * POST /api/admin/guests/retention — runs the monthly retention job now
 * (#433, D134): forgets every guest whose last trip and sign-up are older
 * than the retention period, as the job on the 1st does. A sys-admin with
 * two-step sign-in, with `confirm: true`. Can't be undone; each guest
 * forgotten is audited with the reason "retention".
 */
export default defineEventHandler(async (event) => {
  await requireMoneyAdmin(event)
  if (!body.safeParse(await readBody(event).catch(() => null)).success) throw createError({ statusCode: 400, statusMessage: 'Confirm to forget every guest past the retention period' })
  setHeader(event, 'cache-control', 'private, no-store')
  return await retentionSweep()
})
