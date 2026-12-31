import { requireMoneyAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { ticketAsk } from '../../../../utils/huntTicketAsk'
import { openTicket } from '../../../../utils/huntTicketData'

/** POST /api/admin/hunts/tickets — a sys-admin with two-step sign-in puts a public hunt on sale (#1114, D517), and so says yes to its refunds at the cutoff. 422 with `blockers` while anything stops it */
export default defineEventHandler(async (event) => {
  const user = await requireMoneyAdmin(event)
  return await openTicket(ticketAsk(await readBody(event).catch(() => null)), user.id)
})
