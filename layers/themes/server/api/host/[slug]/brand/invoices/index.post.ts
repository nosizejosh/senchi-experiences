import { z } from '../../../../../../../shared/app/utils/zod'
import { corporateFail } from '../../../../../../../booking/server/utils/corporateRoute'
import { issueBrandInvoice } from '../../../../../utils/hostBrand'
import { requireBrandBilling } from '../../../../../utils/hostBrandRoute'

const body = z.object({ amountPesewas: z.number().int(), from: z.string().max(10), to: z.string().max(10), po: z.string().max(60).nullish() })

/** POST /api/host/:slug/brand/invoices — 82Brands invoices a host for the add-on (#142, D284); sys-admin with two-step sign-in */
export default defineEventHandler(async (event) => {
  const access = await requireBrandBilling(event, 'invoice a host for its brand')
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Give the amount and the first and last day it covers.' })
  try {
    return await issueBrandInvoice(access.org.id, parsed.data, access.user.id)
  }
  catch (err) {
    corporateFail(err)
  }
})
