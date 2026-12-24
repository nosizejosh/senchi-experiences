import { z } from 'zod'
import { requireMoneyAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { makeFounding } from '../../../utils/founding'

const body = z.object({ count: z.number().int().min(1).max(50), reason: z.string().trim().min(3).max(300) })

/** POST /api/admin/founding-codes — makes invitations, each good for one booking (#65, D315). A sys-admin with two-step sign-in and a reason; sends nothing */
export default defineEventHandler(async (event) => {
  const user = await requireMoneyAdmin(event)
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Say how many (1 to 50) and why' })
  return { codes: await makeFounding(b.data.count, { userId: user.id, reason: b.data.reason }) }
})
