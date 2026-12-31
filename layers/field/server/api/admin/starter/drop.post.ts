import { z } from '../../../../../shared/app/utils/zod'
import { requireMoneyAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { isPlaceUse, type PlaceUse } from '../../../../shared/utils/starter'
import { dropStarter } from '../../../utils/starter'

/** POST /api/admin/starter/drop { use, region? } — lets go of the starter places of one use nobody will check, everywhere or in one region (#1306, D482). Sys-admins with two-step sign-in */
const body = z.object({ use: z.string().refine(isPlaceUse), region: z.string().trim().min(1).max(40).nullable().default(null) }).strict()
export default defineEventHandler(async (event) => {
  const me = await requireMoneyAdmin(event)
  const input = body.safeParse(await readBody(event).catch(() => null))
  if (!input.success) throw createError({ statusCode: 400, statusMessage: 'Choose which to drop.' })
  return await dropStarter(me.id, input.data.use as PlaceUse, input.data.region)
})
