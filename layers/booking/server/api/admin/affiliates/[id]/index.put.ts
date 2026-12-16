import { z } from 'zod'
import { requireMoneyAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { saveAffiliate } from '../../../../utils/referrals'
import { BookingError } from '../../../../utils/submitBooking'

const body = z.object({
  slug: z.string().trim().toLowerCase().max(41),
  name: z.string().trim().min(1).max(80),
  /** A partner organisation (D24), or null for a person; left out keeps what's on file */
  partnerOrganizationId: z.string().uuid().nullable().optional(),
  shareKind: z.enum(['margin_percent', 'fixed']).nullable().default(null),
  shareValue: z.number().int().nullable().default(null),
  /** Paystack's recipient code; left out or empty keeps the one on file */
  payoutRecipientRef: z.string().trim().max(60).nullable().optional(),
  active: z.boolean().default(true),
  reason: z.string().trim().min(3).max(300)
})

/** PUT /api/admin/affiliates/:id — changes an affiliate (D171); bookings already made keep the terms they copied */
export default defineEventHandler(async (event) => {
  const user = await requireMoneyAdmin(event)
  const id = String(getRouterParam(event, 'id') ?? '')
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!/^[0-9a-f-]{36}$/.test(id)) throw createError({ statusCode: 404, statusMessage: 'Affiliate not found' })
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Give a link name, a name and a reason' })
  const { reason, ...input } = b.data
  try {
    return await saveAffiliate(id, input, { userId: user.id, reason })
  }
  catch (err) {
    if (err instanceof BookingError) throw createError({ statusCode: err.statusCode, statusMessage: err.message })
    throw err
  }
})
