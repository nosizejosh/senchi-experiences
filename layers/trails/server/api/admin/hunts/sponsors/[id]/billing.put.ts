import { requireMoneyAdmin } from '../../../../../../../payments/server/utils/requireSysAdmin'
import { idIn, sponsorAsk } from '../../../../../utils/sponsorAsk'
import { saveBilling } from '../../../../../utils/sponsorInvoices'

/** PUT /api/admin/hunts/sponsors/:id/billing — a sys-admin with two-step sign-in says who a sponsor's invoices are made out to (#1338) */
export default defineEventHandler(async (event) => {
  const user = await requireMoneyAdmin(event)
  const id = idIn(event)
  await saveBilling(id, sponsorAsk('billing', await readBody(event).catch(() => null)), user.id)
  return { ok: true }
})
