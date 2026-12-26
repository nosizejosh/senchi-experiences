import { z } from '../../../../../../../shared/app/utils/zod'
import { requireHostAccess } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { isBookingCode } from '../../../../../../shared/utils/holds'
import { requireTwoStep } from '../../../../../utils/twoStep'
import { mustBeHosts, recordPayback } from '../../../../../utils/credit'
import { corporateFail } from '../../../../../utils/corporateRoute'

const body = z.object({ amountPesewas: z.number().int(), sentOn: z.string().max(10), reference: z.string().max(60), sent: z.literal(true) })

/**
 * POST /api/host/:slug/bookings/:code/paybacks — records that 82Brands paid a
 * company's bank transfer back after its booking on credit was cancelled
 * (#632, D287). A one-way door: only a sys-admin with two-step sign-in who
 * has sent it from 82Brands' account (`sent: true`), never more than the
 * transfers above the charge, or on one Finance settles by hand than what
 * came by bank (#801, D369). The app sends no money here. Audited.
 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event, { write: true })
  const code = String(getRouterParam(event, 'code') ?? '').toUpperCase()
  if (!isBookingCode(code)) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  await mustBeHosts(access.org.id, { booking: code })
  if (!isSystemAdmin(access.user.role)) throw createError({ statusCode: 403, statusMessage: 'Only 82Brands records money paid back: ask a sys-admin.' })
  await requireTwoStep(access.user.id, 'record money paid back')
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Give the amount, the day it left the account and the bank\'s reference, and tick that you have sent it.' })
  try {
    return await recordPayback(access.org.id, code, parsed.data, access.user.id)
  }
  catch (err) {
    corporateFail(err)
  }
})
