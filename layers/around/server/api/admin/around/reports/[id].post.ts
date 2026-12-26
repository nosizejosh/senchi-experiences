import { requireMoneyAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { z } from '../../../../../../shared/app/utils/zod'
import { decideReport, openReport } from '../../../../utils/aroundReports'

const body = z.object({ outcome: z.enum(['back', 'off']), note: z.string().max(500) }).strict()

/**
 * POST /api/admin/around/reports/:id — { outcome, note } (#982, D409): lets
 * whoever was reported be seen again (`back`) or keeps them off (`off`).
 * Sys-admins with two-step sign-in, once the chat has been opened (409
 * before), with a reason; audited by id.
 */
export default defineEventHandler(async (event) => {
  const admin = await requireMoneyAdmin(event)
  const id = getRouterParam(event, 'id') ?? ''
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Choose what happens, and say why.' })
  setHeader(event, 'cache-control', 'no-store')
  await decideReport(id, admin.id, parsed.data)
  return await openReport(id, admin.id, { quiet: true })
})
