import { z } from '../../../../../../../../shared/app/utils/zod'
import { corporateFail } from '../../../../../../../../booking/server/utils/corporateRoute'
import { voidBrandInvoice } from '../../../../../../utils/hostBrand'
import { brandInvoiceParam, requireBrandBilling } from '../../../../../../utils/hostBrandRoute'

const body = z.object({ reason: z.string().max(400) })

/** POST /api/host/:slug/brand/invoices/:number/void — an unpaid invoice is voided with a reason, and kept */
export default defineEventHandler(async (event) => {
  const access = await requireBrandBilling(event, 'void a brand invoice')
  const number = brandInvoiceParam(event)
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Say why it is void.' })
  try {
    return await voidBrandInvoice(access.org.id, number, parsed.data.reason, access.user.id)
  }
  catch (err) {
    corporateFail(err)
  }
})
