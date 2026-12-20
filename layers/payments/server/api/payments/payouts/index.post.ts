import { z } from 'zod'
import { requireMoneyAdmin } from '../../../utils/requireSysAdmin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { usePayoutService } from '../../../utils/payouts'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { PAYSTACK_RULES } from '../../../../../booking/shared/utils/termsFeesRules'

/**
 * POST /api/payments/payouts — sys-admin with two-step sign-in only (D61).
 *
 * Pays one partner by mobile money: registers the recipient, then disburses.
 * Used to test payouts end to end in Paystack test mode now, and by the
 * admin payout list later (slice 4). Refuses unless NUXT_PAYOUTS_ENABLED=true.
 * The final status arrives later on the webhook (transfer.success / failed /
 * reversed).
 */
const bodySchema = z.object({
  partnerName: z.string().min(1).max(100),
  phone: z.string().min(9).max(16),
  network: z.string().min(2).max(20),
  country: z.string().length(2).default('GH'),
  currency: z.string().length(3).default('GHS'),
  /** Pesewas, positive integer; at most System → Payments' transfer cap (#659, D12), checked below */
  amountPesewas: z.number().int().positive(),
  reason: z.string().min(1).max(100),
  /** Our payout id or booking line id, used to build the provider reference. */
  seed: z.string().min(1).max(40)
})

export default defineEventHandler(async (event) => {
  const currentUser = await requireMoneyAdmin(event)

  const payouts = usePayoutService()
  if (!payouts.enabled) {
    throw createError({ statusCode: 409, statusMessage: 'Payouts are switched off', message: 'Set NUXT_PAYOUTS_ENABLED=true to enable payouts' })
  }

  const body = await readValidatedBody(event, bodySchema.parse)
  // D12's safety limit for one transfer, System → Payments (#659)
  const cap = (await rulesNow(PAYSTACK_RULES)).transferCapPesewas
  if (body.amountPesewas > cap) throw createError({ statusCode: 400, statusMessage: `At most ${cap / 100} cedis in one payout (System → Payments)` })
  const country = body.country.toUpperCase()

  const { recipientCode } = await payouts.createRecipient({
    name: body.partnerName,
    phone: body.phone,
    network: body.network,
    country
  })

  const reference = payouts.generateReference(country, body.seed)
  const result = await payouts.disburse({
    recipientCode,
    amountPesewas: body.amountPesewas,
    currency: body.currency.toUpperCase(),
    reference,
    reason: body.reason,
    country,
    phone: body.phone,
    network: body.network,
    recipientName: body.partnerName
  })

  await logAuditEvent({
    userId: currentUser.id,
    category: 'payment',
    action: 'partner_payout',
    targetType: 'payout',
    targetId: reference,
    status: result.success ? 'pending' : 'failure',
    // No phone number or recipient details in the audit log
    details: JSON.stringify({ provider: result.provider, amountPesewas: body.amountPesewas, status: result.status, error: result.error })
  })

  return { reference, ...result }
})
