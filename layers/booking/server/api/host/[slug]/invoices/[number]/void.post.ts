import { z } from '../../../../../../../shared/app/utils/zod'
import { requireHostAccess } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { INVOICE_RE } from '../../../../../../shared/utils/corporate'
import { voidInvoice } from '../../../../../utils/corporate'
import { corporateFail } from '../../../../../utils/corporateRoute'

const body = z.object({ reason: z.string().max(400) })

/**
 * POST /api/host/:slug/invoices/:number/void — voids an invoice in force
 * (#63, D224): owners and admins, or a sys-admin, with a reason (3 to 300
 * characters). It is kept, marked void; its number is never used again.
 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event, { write: true })
  const number = String(getRouterParam(event, 'number') ?? '').toUpperCase()
  if (!INVOICE_RE.test(number)) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Say why it is void.' })
  try {
    return await voidInvoice(access.org.id, number, parsed.data.reason, access.user.id)
  }
  catch (err) {
    corporateFail(err)
  }
})
