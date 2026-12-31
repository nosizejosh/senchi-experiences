import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { sponsorAsk } from '../../../../utils/sponsorAsk'
import { saveSponsor } from '../../../../utils/sponsorData'

/** POST /api/admin/hunts/sponsors — a sys-admin adds a sponsor (#1114, D518). It shows nowhere until it is switched on; 422 with `problems` when its words or logo don't pass */
export default defineEventHandler(async (event) => {
  const user = await requireSysAdmin(event)
  return await saveSponsor(null, sponsorAsk('sponsor', await readBody(event).catch(() => null)), user.id)
})
