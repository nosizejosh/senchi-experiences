import { z } from '../../../../../../../shared/app/utils/zod'
import { requireHostAccess, UUID } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { isBookingCode } from '../../../../../../shared/utils/holds'
import { setBookingCompany } from '../../../../../utils/corporate'
import { corporateFail } from '../../../../../utils/corporateRoute'

const body = z.object({ accountId: z.string().regex(UUID).nullable() })

/**
 * POST /api/host/:slug/bookings/:code/company — names the company a booking
 * is for, or none (#63, D223): owners and admins, or a sys-admin. Body:
 * { accountId | null }. Its rate card then starts the quote. Refused (409)
 * on a booking that has ended, for an inactive company, and while an
 * invoice is in force (void it first).
 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event, { write: true })
  const code = String(getRouterParam(event, 'code') ?? '').toUpperCase()
  if (!isBookingCode(code)) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Give the company (its id), or null for none.' })
  try {
    return await setBookingCompany(access.org.id, code, parsed.data.accountId, access.user.id)
  }
  catch (err) {
    corporateFail(err)
  }
})
