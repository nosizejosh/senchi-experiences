import { z } from '../../../../../../shared/app/utils/zod'
import { requireMoneyAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { routeId } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { approve } from '../../../../approvals/approvals'

const body = z.object({ seal: z.string().regex(/^[0-9a-f]{64}$/) })

/**
 * POST /api/admin/approvals/:id/approve — yes, to what `seal` was shown as
 * (#1090, D451). A sys-admin with two-step sign-in, read from the database;
 * never the one who asked, for money (403). Changed since, run out or answered
 * already: 409, and nothing is done.
 */
export default defineEventHandler(async (event) => {
  const me = await requireMoneyAdmin(event)
  const id = routeId(event)
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Reload the page, then approve it again.' })
  return approve(id, b.data.seal, me.id)
})
