import { z } from 'zod'
import { requireMoneyAdmin } from '~~/layers/payments/server/utils/requireSysAdmin'

const body = z.strictObject({ orgId: z.uuid(), seenAt: z.iso.datetime(), yes: z.boolean(), words: z.string().trim().max(300).optional() })

/** POST /api/admin/ride-terms/answer — 82Brands' yes or no to what an owner's trips cost (#1121, D292, D326). A sys-admin with two-step sign-in, for the version they read */
export default defineEventHandler(async (event) => {
  const user = await requireMoneyAdmin(event)
  return await answerTerms(await readFleetBody(event, body, 'Say which owner, and yes or no'), user.id)
})
