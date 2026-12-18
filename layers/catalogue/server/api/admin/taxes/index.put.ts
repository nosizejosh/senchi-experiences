import { z } from '../../../../../shared/app/utils/zod'
import { requireMoneyAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { saveTaxSettings } from '../../../utils/taxSettings'
import { taxWithDefaults } from '../../../../shared/utils/tax'

const body = z.object({ settings: z.record(z.string(), z.unknown()), reason: z.string().max(300), basedOn: z.string().max(40).nullable() })

/**
 * PUT /api/admin/taxes — saves the tax and withholding settings (D215, D216):
 * money, so a sys-admin with two-step sign-in, a reason, values in bounds
 * (422) and the version read (409). New quotes, bookings and payouts follow;
 * earlier ones keep their terms.
 */
export default defineEventHandler(async (event) => {
  const user = await requireMoneyAdmin(event)
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Send the settings, a reason and the version you read' })
  return await saveTaxSettings(taxWithDefaults(b.data.settings), { userId: user.id, reason: b.data.reason, basedOn: b.data.basedOn })
})
