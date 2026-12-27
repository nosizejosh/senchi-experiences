import { z } from '../../../../../../../shared/app/utils/zod'
import { requireHostAccess } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { isBookingCode } from '../../../../../../shared/utils/holds'
import { requireTwoStep } from '../../../../../utils/twoStep'
import { mustBeHosts } from '../../../../../utils/credit'
import { setChargeShares } from '../../../../../utils/chargeShares'
import { corporateFail } from '../../../../../utils/corporateRoute'

const body = z.object({ on: z.boolean() })

/**
 * POST /api/host/:slug/bookings/:code/charge-shares — puts the partners' and
 * host's shares of a charge the company paid by bank on the payout list, or
 * takes them off until one has been sent or paid (#921, D394). For a booking on
 * credit Finance settles by hand whose money was in already, or was recorded
 * without the tick. A one-way door (money owed to partners): only a sys-admin
 * with two-step sign-in. It pays nobody. Audited.
 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event, { write: true })
  const code = String(getRouterParam(event, 'code') ?? '').toUpperCase()
  if (!isBookingCode(code)) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  await mustBeHosts(access.org.id, { booking: code })
  if (!isSystemAdmin((access.user as { role?: string | null }).role)) throw createError({ statusCode: 403, statusMessage: 'Only 82Brands puts shares on the payout list: ask a sys-admin.' })
  await requireTwoStep(access.user.id, 'put shares on the payout list')
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Say whether the shares go on the payout list.' })
  try {
    return await setChargeShares(access.org.id, code, parsed.data.on, access.user.id)
  }
  catch (err) {
    corporateFail(err)
  }
})
