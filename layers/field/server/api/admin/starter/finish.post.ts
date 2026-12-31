import { z } from '../../../../../shared/app/utils/zod'
import { requireMoneyAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { finishStarter } from '../../../utils/starter'

/** POST /api/admin/starter/finish { reason } — we are done with the open data: every row of it is deleted, and only what scouts proved is left (#1306, D482). Can't be undone. Sys-admins with two-step sign-in, who say why */
const body = z.object({ reason: z.string().trim().min(3).max(300) }).strict()
export default defineEventHandler(async (event) => {
  const me = await requireMoneyAdmin(event)
  const input = body.safeParse(await readBody(event).catch(() => null))
  if (!input.success) throw createError({ statusCode: 400, statusMessage: 'Say why, in a few words (up to 300 characters).' })
  return await finishStarter(me.id, input.data.reason)
})
