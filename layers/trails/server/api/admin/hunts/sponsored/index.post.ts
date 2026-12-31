import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { sponsorAsk } from '../../../../utils/sponsorAsk'
import { putSponsorOn } from '../../../../utils/sponsorData'

/** POST /api/admin/hunts/sponsored — a sys-admin puts a sponsor on a hunt (#1114, D518): where its name goes and what it agreed to pay */
export default defineEventHandler(async (event) => {
  const user = await requireSysAdmin(event)
  return await putSponsorOn(sponsorAsk('putOn', await readBody(event).catch(() => null)), user.id)
})
