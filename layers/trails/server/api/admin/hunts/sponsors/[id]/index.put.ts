import { requireSysAdmin } from '../../../../../../../payments/server/utils/requireSysAdmin'
import { idIn, sponsorAsk } from '../../../../../utils/sponsorAsk'
import { saveSponsor } from '../../../../../utils/sponsorData'

/** PUT /api/admin/hunts/sponsors/:id — a sys-admin changes a sponsor (#1114). New words or a new logo go off again until they are read */
export default defineEventHandler(async (event) => {
  const user = await requireSysAdmin(event)
  return await saveSponsor(idIn(event), sponsorAsk('sponsor', await readBody(event).catch(() => null)), user.id)
})
