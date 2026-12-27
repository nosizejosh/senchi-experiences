import { z } from '../../../../../../../shared/app/utils/zod'
import { requireHostAccess } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { isBookingCode } from '../../../../../../shared/utils/holds'
import { requireTwoStep } from '../../../../../utils/twoStep'
import { recordTransfer, mustBeHosts } from '../../../../../utils/credit'
import { corporateFail } from '../../../../../utils/corporateRoute'

const body = z.object({ amountPesewas: z.number().int(), receivedOn: z.string().max(10), reference: z.string().max(60), seen: z.literal(true), shares: z.boolean().optional() })

/**
 * POST /api/host/:slug/bookings/:code/transfers — records a bank transfer on
 * a booking on credit (#583, D254). A one-way door (marking money received
 * that Paystack can't verify, D23): only a sys-admin with two-step sign-in
 * who has seen it in 82Brands' account (`seen: true`). The amount can't be
 * more than is left; when the total is in, the booking is paid. On one Finance
 * settles by hand, `shares: true` also puts the partners' and host's shares of
 * the charge on the payout list (#921, D394); without it nothing joins. Audited.
 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event, { write: true })
  const code = String(getRouterParam(event, 'code') ?? '').toUpperCase()
  if (!isBookingCode(code)) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  await mustBeHosts(access.org.id, { booking: code })
  if (!isSystemAdmin(access.user.role)) throw createError({ statusCode: 403, statusMessage: 'Only 82Brands records bank transfers: ask a sys-admin.' })
  await requireTwoStep(access.user.id, 'record a bank transfer')
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Give the amount, the day it reached the account and the bank\'s reference, and tick that you have seen it there.' })
  try {
    const r = await recordTransfer(access.org.id, code, parsed.data, access.user.id)
    return { id: r.id, leftPesewas: r.leftPesewas, paid: r.paid }
  }
  catch (err) {
    corporateFail(err)
  }
})
