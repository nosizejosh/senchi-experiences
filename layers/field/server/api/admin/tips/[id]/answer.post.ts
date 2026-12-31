import { z } from '../../../../../../shared/app/utils/zod'
import { requireMoneyAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { routeId, UUID } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { TIP_NAME_MOST, TIP_VERDICT_KEYS } from '../../../../../shared/utils/tips'
import { answerFor } from '../../../../utils/tips'
import { lookAtTips } from '../../../../utils/tipQueue'

/** POST /api/admin/tips/:id/answer — our answer, which can earn a reward, so a sys-admin with two-step sign-in (D508). What it earns is the setting's, never the request's */
const body = z.object({ verdict: z.enum(TIP_VERDICT_KEYS as [string, ...string[]]), category: z.string().max(40).nullish(), into: z.string().regex(UUID).nullish(), spoke: z.boolean().optional(), name: z.string().trim().min(2).max(TIP_NAME_MOST).optional() }).strict()
export default defineEventHandler(async (event) => {
  const me = await requireMoneyAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  const input = body.safeParse(await readBody(event).catch(() => null))
  if (!input.success) throw createError({ statusCode: 400, statusMessage: 'That answer can\'t be read. Reload the page and try again.' })
  const done = await answerFor(me.id, routeId(event), input.data as Parameters<typeof answerFor>[2])
  // What it earned, and the spotter's news, right after; if that stops, the hour's run does it
  await lookAtTips()
  return done
})
