import { z } from 'zod'
import { requireMoneyAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { saveAffiliate } from '../../../utils/referrals'
import { BookingError } from '../../../utils/submitBooking'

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

/**
 * POST /api/admin/affiliates — adds an affiliate (D171): a link name, their
 * own share or the setting's, Paystack's recipient code (never a number). A
 * sys-admin with two-step sign-in and a reason; history and audit.
 */
export default defineEventHandler(async (event) => {
  const user = await requireMoneyAdmin(event)
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Give a link name, a name and a reason' })
  const { reason, ...input } = b.data
  try {
    return await saveAffiliate(null, input, { userId: user.id, reason })
  }
  catch (err) {
    if (err instanceof BookingError) throw createError({ statusCode: err.statusCode, statusMessage: err.message })
    throw err
  }
})
