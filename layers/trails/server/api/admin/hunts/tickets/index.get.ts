import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { HUNT_TICKET_RULES } from '../../../../../shared/utils/huntTicketRules'
import { ticketList, ticketProducts } from '../../../../utils/huntTicketData'

/** GET /api/admin/hunts/tickets — sys-admins (#1114): the public hunts, what one can be sold as, and today's rules. Counts and booking codes; no guest */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'no-store')
  const [tickets, products, rules] = await Promise.all([ticketList(), ticketProducts(), rulesNow(HUNT_TICKET_RULES)])
  return { tickets, products, rules }
})
