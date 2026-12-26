import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { huntAsk } from '../../../utils/huntAsk'
import { openHunt } from '../../../utils/huntData'

/** POST /api/admin/hunts — a sys-admin opens a hunt for one shared plan (#934, D386). 422 with `blockers` while anything stops it; audited `hunt.opened` */
export default defineEventHandler(async (event) => {
  const user = await requireSysAdmin(event)
  return await openHunt(huntAsk(await readBody(event).catch(() => null)), user.id)
})
