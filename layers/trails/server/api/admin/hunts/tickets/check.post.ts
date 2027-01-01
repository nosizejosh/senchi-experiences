import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { ticketAsk } from '../../../../utils/huntTicketAsk'
import { checkTicket } from '../../../../utils/huntTicketData'

/** POST /api/admin/hunts/tickets/check — sys-admins (#1114): what still stops this hunt going on sale. Saves nothing */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  return await checkTicket(ticketAsk(await readBody(event).catch(() => null)))
})
