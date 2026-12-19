import { z } from '../../../../../../../shared/app/utils/zod'
import { requireHostAccess, routeId } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { requireTwoStep } from '../../../../../utils/twoStep'
import { setCreditTerms, mustBeHosts } from '../../../../../utils/credit'
import { corporateFail } from '../../../../../utils/corporateRoute'

const body = z.object({ credit: z.object({ days: z.number().int(), limitPesewas: z.number().int() }).nullable() })

/**
 * PUT /api/host/:slug/companies/:id/credit — grants a company credit terms,
 * or takes them off (#583, D254). A one-way door (money owed with no money
 * in): 82Brands carries the risk, so only a sys-admin with two-step sign-in,
 * never a host's owner. Body: { credit: { days, limitPesewas } | null }.
 * Bookings already on credit keep theirs. Another host's company is 404.
 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event, { write: true })
  const id = routeId(event)
  await mustBeHosts(access.org.id, { account: id })
  if (!isSystemAdmin(access.user.role)) throw createError({ statusCode: 403, statusMessage: 'Only 82Brands grants credit: ask a sys-admin.' })
  await requireTwoStep(access.user.id, 'grant credit')
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Give the net days and the credit limit in pesewas, or null for none.' })
  try {
    return await setCreditTerms(access.org.id, id, parsed.data.credit, access.user.id)
  }
  catch (err) {
    corporateFail(err)
  }
})
