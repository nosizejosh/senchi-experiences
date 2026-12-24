import { requireHostAccess } from '../../../../../catalogue/server/utils/hostCatalogue'
import { todayForHost } from '../../../utils/staffBookings'
import { staffSpan } from '../../../../shared/utils/staff'
import { whatsappOn } from '~~/server/utils/whatsapp'
import { hostChats } from '../../../../../messaging/server/utils/whatsappChats'

/**
 * GET /api/host/:slug/today — what needs action (#45, D104): stops waiting
 * on a partner with the time left, quote requests, quotes out, balances due
 * within a week, holds about to lapse, and today's and tomorrow's trips;
 * for owners and admins, guests waiting for a person on WhatsApp (#61).
 * The host's members, or a sys-admin; another host's address is refused.
 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event)
  setHeader(event, 'cache-control', 'private, no-store')
  const today = await todayForHost(access.org.id)
  if (!whatsappOn() || !access.canEdit) return today
  const waiting = (await hostChats(access.org.id)).filter(c => c.waiting)
  return { ...today, chats: waiting.map(c => ({ code: c.id, title: 'A guest on WhatsApp', detail: `${c.why ?? 'Waiting for a person.'} Waiting ${staffSpan((Date.now() - Date.parse(c.waitingSince!)) / 60_000)}`, due: c.waitingSince!, late: false })) }
})
