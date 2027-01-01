import { requireMoneyAdmin } from '../../../../../../../../payments/server/utils/requireSysAdmin'
import { idIn, sponsorAsk } from '../../../../../../utils/sponsorAsk'
import { voidSponsorInvoice } from '../../../../../../utils/sponsorInvoices'

/** POST /api/admin/hunts/sponsored/:id/invoices/void — a sys-admin with two-step sign-in voids an unpaid invoice, with the reason (#1338). It is kept and still downloads, marked void */
export default defineEventHandler(async (event) => {
  const user = await requireMoneyAdmin(event)
  const id = idIn(event)
  const ask = sponsorAsk('void', await readBody(event).catch(() => null))
  await voidSponsorInvoice(id, ask.number, ask.reason, user.id)
  return { ok: true }
})
