import { z } from '../../../../../../../shared/app/utils/zod'
import { requireHostAccess, routeId } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { requireMoneyAdmin } from '../../../../../../../payments/server/utils/requireSysAdmin'
import { buildPayouts } from '../../../../../utils/payoutList'
import { decideShare } from '../../../../../utils/splitCheckout'

const body = z.object({
  outcome: z.enum(['made', 'not_made', 'returned']),
  /** For made: what reached the partner, up to the share asked for */
  amountPesewas: z.number().int().positive().optional(),
  /** What Paystack's dashboard shows, in a few words: no names or numbers */
  note: z.string().trim().min(3).max(200),
  confirm: z.literal(true)
})

/**
 * POST /api/host/:slug/payouts/shares/:id — what happened to a partner's share
 * at checkout, once a person has looked in Paystack (#67, D290): made or
 * not_made for an unclear one, returned for one that came back. A sys-admin
 * with two-step sign-in, like every send from Paystack. The list is built
 * again so the partner's payout shows what is left. Audited; no money moves.
 */
export default defineEventHandler(async (event) => {
  const user = await requireMoneyAdmin(event)
  const access = await requireHostAccess(event, { write: true })
  const id = routeId(event)
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Say what happened (made, not_made or returned), why in a few words, and confirm: true' })
  const r = await decideShare(access.org.id, id, { outcome: b.data.outcome, amountPesewas: b.data.amountPesewas, note: b.data.note, by: user.id })
  if ('error' in r) throw createError({ statusCode: r.statusCode, statusMessage: r.error })
  await buildPayouts({ orgId: access.org.id, by: user.id })
  return r
})
