import { z } from '../../../../../../../shared/app/utils/zod'
import { requireHostAccess } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { isBookingCode } from '../../../../../../shared/utils/holds'
import { PO_RE } from '../../../../../../shared/utils/corporate'
import { issueInvoice } from '../../../../../utils/corporate'
import { corporateFail } from '../../../../../utils/corporateRoute'

const body = z.object({ po: z.string().trim().regex(PO_RE).nullish().or(z.literal('')) })

/**
 * POST /api/host/:slug/bookings/:code/invoices — issues the booking's invoice
 * (#63, D224): owners and admins, or a sys-admin. Body: { po? }, the
 * company's purchase-order number. Needs a company and a price; the number
 * is the next in 82Brands' series. If the booking changed since its last
 * invoice, that one is void and names this one. 409 when the one in force
 * already says the same. Moves no money.
 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event, { write: true })
  const code = String(getRouterParam(event, 'code') ?? '').toUpperCase()
  if (!isBookingCode(code)) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const parsed = body.safeParse(await readBody(event).catch(() => ({})) ?? {})
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'A purchase-order number is up to 40 letters, digits, spaces and / . _ # -' })
  try {
    return await issueInvoice(access.org.id, code, { po: parsed.data.po || null, by: access.user.id })
  }
  catch (err) {
    corporateFail(err)
  }
})
