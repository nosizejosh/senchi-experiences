import { requireMoneyAdmin } from '../../../../../../../payments/server/utils/requireSysAdmin'
import { z } from '../../../../../../../shared/app/utils/zod'
import { callOffTicket } from '../../../../../utils/huntTicketData'
import { idIn } from '../../../../../utils/sponsorAsk'

const body = z.object({ reason: z.string().max(300), players: z.number().int().min(0), confirm: z.literal(true) }).strict()

/** POST /api/admin/hunts/tickets/:id/off — a sys-admin with two-step sign-in calls a public hunt off before it starts, and everyone is refunded in full (#1114, D517). `players`: how many the page showed; 409 when that has changed */
export default defineEventHandler(async (event) => {
  const user = await requireMoneyAdmin(event)
  const id = idIn(event)
  const p = body.safeParse(await readBody(event).catch(() => null))
  if (!p.success) throw createError({ statusCode: 400, statusMessage: 'Say why, and confirm how many players are refunded.' })
  await callOffTicket(id, p.data, user.id)
  return { ok: true }
})
