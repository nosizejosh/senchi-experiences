import { z } from '../../../../../../shared/app/utils/zod'
import { requireMoneyAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { routeId } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { edit } from '../../../../approvals/approvals'

const body = z.object({ seal: z.string().regex(/^[0-9a-f]{64}$/), change: z.record(z.string(), z.unknown()) })

/** POST /api/admin/approvals/:id/edit — changes what its kind lets an approver change (a refund, to less), kept beside what was asked; it then waits for a yes to what it is now (#1090, D451). A sys-admin with two-step sign-in */
export default defineEventHandler(async (event) => {
  const me = await requireMoneyAdmin(event)
  const id = routeId(event)
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Reload the page, then change it again.' })
  return edit(id, b.data.seal, b.data.change, me.id)
})
