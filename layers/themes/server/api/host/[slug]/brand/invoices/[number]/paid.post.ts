import { z } from '../../../../../../../../shared/app/utils/zod'
import { corporateFail } from '../../../../../../../../booking/server/utils/corporateRoute'
import { payBrandInvoice } from '../../../../../../utils/hostBrand'
import { brandInvoiceParam, requireBrandBilling } from '../../../../../../utils/hostBrandRoute'

const body = z.object({ paidOn: z.string().max(10), reference: z.string().max(80), seen: z.literal(true) })

/**
 * POST /api/host/:slug/brand/invoices/:number/paid — records the bank transfer
 * that paid it. Money Paystack can't verify (D23), so as with credit (D254):
 * a sys-admin with two-step sign-in who has seen it in 82Brands' account.
 */
export default defineEventHandler(async (event) => {
  const access = await requireBrandBilling(event, 'record that a host has paid')
  const number = brandInvoiceParam(event)
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Give the day it reached the account and the bank\'s reference, and tick that you have seen it there.' })
  try {
    return await payBrandInvoice(access.org.id, number, parsed.data, access.user.id)
  }
  catch (err) {
    corporateFail(err)
  }
})
