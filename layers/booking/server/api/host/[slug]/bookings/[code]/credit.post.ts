import { z } from '../../../../../../../shared/app/utils/zod'
import { requireHostAccess } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { isBookingCode } from '../../../../../../shared/utils/holds'
import { requireTwoStep } from '../../../../../utils/twoStep'
import { confirmOnCredit, mustBeHosts } from '../../../../../utils/credit'
import { corporateFail } from '../../../../../utils/corporateRoute'

const body = z.object({ confirm: z.literal(true), expectPesewas: z.number().int().positive() })

/**
 * POST /api/host/:slug/bookings/:code/credit — confirms a whole booking on
 * credit against its invoice (#583, D254). A one-way door (money owed with
 * no money in): owners and admins, or a sys-admin, with two-step sign-in,
 * with `confirm: true` and the total they were shown (`expectPesewas`; 409
 * if it changed). Refused (409) with the reason when the company has no
 * terms, the credit left is too little, it's overdue, the booking was paid
 * towards or split, has no invoice in force, or a place has gone.
 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event, { write: true })
  const code = String(getRouterParam(event, 'code') ?? '').toUpperCase()
  if (!isBookingCode(code)) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  await mustBeHosts(access.org.id, { booking: code })
  await requireTwoStep(access.user.id, 'confirm a booking on credit')
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Tick that the company owes this, and send the total you were shown.' })
  try {
    return await confirmOnCredit(access.org.id, code, parsed.data.expectPesewas, access.user.id)
  }
  catch (err) {
    corporateFail(err)
  }
})
