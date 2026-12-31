import { z } from '../../../../../shared/app/utils/zod'
import { requireMoneyAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { removeBasePlaces } from '../../../utils/baseRead'

/** POST /api/admin/base-places/remove — takes every starter place out (#1306, D482): a sys-admin with two-step sign-in, saying so. What scouts found stays */
const body = z.object({ confirm: z.literal('TAKE OUT') }).strict()
export default defineEventHandler(async (event) => {
  const me = await requireMoneyAdmin(event)
  if (!body.safeParse(await readBody(event).catch(() => null)).success) throw createError({ statusCode: 400, statusMessage: 'Type TAKE OUT to go ahead.' })
  return await removeBasePlaces(me.id)
})
