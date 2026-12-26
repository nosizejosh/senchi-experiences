import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { huntAsk } from '../../../utils/huntAsk'
import { checkHunt } from '../../../utils/huntData'

/** POST /api/admin/hunts/check — sys-admins (#934): what still stops this hunt being opened. Saves nothing */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  return await checkHunt(huntAsk(await readBody(event).catch(() => null)))
})
