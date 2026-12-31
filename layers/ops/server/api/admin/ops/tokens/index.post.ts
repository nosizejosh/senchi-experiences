import { z } from '../../../../../../shared/app/utils/zod'
import { requireMoneyAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { makeOpsToken } from '../../../../utils/opsTokens'

const body = z.object({ desk: z.string().max(40), label: z.string().max(200), tools: z.array(z.string().max(40)).max(50), days: z.number() }).strict()

/** POST /api/admin/ops/tokens — makes a desk's token (#1092, D498): { desk, label, tools, days }. The answer is the only time it is ever shown. A sys-admin with two-step sign-in */
export default defineEventHandler(async (event) => {
  const me = await requireMoneyAdmin(event)
  setHeader(event, 'cache-control', 'no-store')
  const input = body.safeParse(await readBody(event).catch(() => null))
  if (!input.success) throw createError({ statusCode: 400, statusMessage: 'Give a desk, what it is for, the tools it may call and its days.' })
  return await makeOpsToken(me.id, input.data)
})
