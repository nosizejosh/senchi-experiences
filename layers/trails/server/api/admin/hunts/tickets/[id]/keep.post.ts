import { requireMoneyAdmin } from '../../../../../../../payments/server/utils/requireSysAdmin'
import { z } from '../../../../../../../shared/app/utils/zod'
import { keepTicket } from '../../../../../utils/huntTicketData'
import { idIn } from '../../../../../utils/sponsorAsk'

const body = z.object({ code: z.string().regex(/^[A-Z]{2,6}-[A-HJ-NP-Z2-9]{6}$/), confirm: z.literal(true) }).strict()

/** POST /api/admin/hunts/tickets/:id/keep — a sys-admin with two-step sign-in gives a booking its ticket again, after it asked for its money back and changed its mind (#1336, D524). No money moves */
export default defineEventHandler(async (event) => {
  const user = await requireMoneyAdmin(event)
  const id = idIn(event)
  const p = body.safeParse(await readBody(event).catch(() => null))
  if (!p.success) throw createError({ statusCode: 400, statusMessage: 'Which booking keeps its ticket?' })
  await keepTicket(id, p.data.code, user.id)
  return { ok: true }
})
