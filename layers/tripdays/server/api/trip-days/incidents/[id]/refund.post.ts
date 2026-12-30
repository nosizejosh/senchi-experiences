import { z } from '../../../../../../shared/app/utils/zod'
import { requireDuty } from '../../../../utils/dutyRoster'
import { askRefund } from '../../../../utils/incidents'
import { idParam } from '../../../../utils/tripDayInput'

const body = z.object({ amountPesewas: z.number().int().min(100).max(100_000_000), why: z.string().max(600), key: z.uuid() })

/** POST /api/trip-days/incidents/:id/refund — asks for money back beyond the terms (#1113, D477): { amountPesewas, why, key }. It moves nothing: it waits in System → Approvals for somebody else's yes. Never more than they have paid. Sys-admins and the duty roster */
export default defineEventHandler(async (event) => {
  const me = await requireDuty(event)
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Give an amount of GH₵1 or more, and why.' })
  setResponseStatus(event, 201)
  return askRefund(idParam(event), b.data.amountPesewas, b.data.why, b.data.key, me.id)
})
