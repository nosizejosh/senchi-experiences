import { z } from 'zod'
import { requireMoneyAdmin } from '~~/layers/payments/server/utils/requireSysAdmin'

const body = z.strictObject({ cars: z.array(z.strictObject({ id: z.uuid(), seenAt: z.iso.datetime() })).min(1).max(1000), yes: z.boolean(), note: z.string().trim().max(300).optional(), reason: z.string().trim().max(300).optional() })

/** POST /api/admin/vehicles/answer — 82Brands' yes to an owner's new cars, or its yes or no to a change of type, seats or price (#1118, D292, D326). A sys-admin with two-step sign-in, for the versions they read */
export default defineEventHandler(async (event) => {
  const user = await requireMoneyAdmin(event)
  return await answerVehicles(await readFleetBody(event, body, 'Say which cars, and yes or no'), user.id)
})
