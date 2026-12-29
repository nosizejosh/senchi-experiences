import { z } from 'zod'
import { platformSetting } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { trace } from '~~/layers/activity/server/utils/trace'
import { fieldsChanged } from '~~/layers/activity/shared/utils/activity'
import { requireLabAdmin } from '../../../utils/requireLabAdmin'
import { LAB_PAY_KEY, labPaySettings } from '../../../utils/labData'

/**
 * PUT /api/admin/lab/settings — sys-admins only (#282, D64): the Test Lab
 * pay rates, in pesewas. Applies to pay worked out from now on, including
 * this month's statement. Audited with old and new values.
 */
const body = z.object({
  ratePesewas: z.number().int().min(100).max(100_000),
  bonusPesewas: z.number().int().min(0).max(100_000),
  bonusCapPercent: z.number().int().min(0).max(100),
  hoursPerTester: z.number().int().min(1).max(160),
  monthlyCapPesewas: z.number().int().min(0).max(10_000_000),
  verifiedFactor: z.number().min(1).max(3)
}).strict()

export default defineEventHandler(async (event) => {
  const admin = await requireLabAdmin(event)
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message ?? 'Check the rates' })
  const before = await labPaySettings()
  await getAdminDB().insert(platformSetting).values({ key: LAB_PAY_KEY, value: parsed.data, updatedBy: admin.id })
    .onConflictDoUpdate({ target: platformSetting.key, set: { value: parsed.data, updatedBy: admin.id, updatedAt: new Date() } })
  const changed = (Object.keys(parsed.data) as Array<keyof typeof parsed.data>).filter(k => parsed.data[k] !== before[k]).map(k => `${k}: ${before[k]} → ${parsed.data[k]}`)
  await trace({ action: 'testlab.pay.update', userId: admin.id, subject: { type: 'platform_setting', id: LAB_PAY_KEY }, change: fieldsChanged({ ...before }, { ...parsed.data }, Object.keys(parsed.data)) })
  return { ok: true, pay: parsed.data, changed }
})
