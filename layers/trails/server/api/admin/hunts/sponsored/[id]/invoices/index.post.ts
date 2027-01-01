import { requireMoneyAdmin } from '../../../../../../../../payments/server/utils/requireSysAdmin'
import { idIn, sponsorAsk } from '../../../../../../utils/sponsorAsk'
import { raiseSponsorInvoice } from '../../../../../../utils/sponsorInvoices'

/** POST /api/admin/hunts/sponsored/:id/invoices — a sys-admin with two-step sign-in raises 82Brands' invoice for what the sponsor agreed to pay (#1338, D526). It is not sent, and moves no money. 409 when the amount shown isn't the one agreed, or one stands already */
export default defineEventHandler(async (event) => {
  const user = await requireMoneyAdmin(event)
  const id = idIn(event)
  return await raiseSponsorInvoice(id, sponsorAsk('invoice', await readBody(event).catch(() => null)), user.id)
})
