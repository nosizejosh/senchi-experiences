import { z } from 'zod'
import { requireMoneyAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { refundGiftCardToBuyer, setCardFrozen } from '../../../../utils/giftCards'
import { BookingError } from '../../../../utils/submitBooking'
import { paystackError } from '../../../../../../payments/server/utils/paystackError'

const body = z.object({
  action: z.enum(['freeze', 'unfreeze', 'refund']),
  reason: z.string().trim().min(3).max(300),
  /** The person ticked "This can't be undone" (a refund to the buyer, D88) */
  confirm: z.literal(true)
})

/**
 * POST /api/admin/gift-cards/:id/action — freeze, unfreeze, or refund an
 * unused card to its buyer within its refund window (D170). Money, so a
 * sys-admin with two-step sign-in, a reason and `confirm: true`. Audited by
 * the card's last four characters.
 */
export default defineEventHandler(async (event) => {
  const user = await requireMoneyAdmin(event)
  const id = String(getRouterParam(event, 'id') ?? '')
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!/^[0-9a-f-]{36}$/.test(id)) throw createError({ statusCode: 404, statusMessage: 'Gift card not found' })
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Choose what to do, say why, and confirm' })
  try {
    if (b.data.action === 'refund') return await refundGiftCardToBuyer(id, { userId: user.id, reason: b.data.reason })
    return await setCardFrozen(id, b.data.action === 'freeze', { userId: user.id, reason: b.data.reason })
  }
  catch (err) {
    if (err instanceof BookingError) throw createError({ statusCode: err.statusCode, statusMessage: err.message })
    return paystackError(err)
  }
})
