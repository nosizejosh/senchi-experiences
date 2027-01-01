import { z } from 'zod'
import { requireMoneyAdmin } from '~~/layers/payments/server/utils/requireSysAdmin'

const body = z.strictObject({ value: z.unknown(), reason: z.string().max(300), basedOn: z.string().max(40).nullable() })

/** PUT /api/admin/fleet/:list — save one of the two lists, whole (#1118, D267, D528). A sys-admin with two-step sign-in, a reason and the version read; what a car still uses can't be taken off */
export default defineEventHandler(async (event) => {
  const user = await requireMoneyAdmin(event)
  const list = fleetListOf(event)
  const b = await readFleetBody(event, body, 'Send the list, a reason and the version you read')
  const out = await saveFleetList(list, b.value, { userId: user.id, reason: b.reason, basedOn: b.basedOn })
  // A type drawn as another shape is sold as it, so which rides count its cars changes
  if (list === 'types') await syncFleetProducts({ userId: user.id, reason: 'cars changed' })
  return out
})
