import { requireSysAdmin } from '../../../../../../../payments/server/utils/requireSysAdmin'
import { idIn } from '../../../../../utils/sponsorAsk'
import { takeSponsorOff } from '../../../../../utils/sponsorData'

/** DELETE /api/admin/hunts/sponsored/:id — a sys-admin takes a sponsor off a hunt, before its money or its report (#1114) */
export default defineEventHandler(async (event) => {
  const user = await requireSysAdmin(event)
  await takeSponsorOff(idIn(event), user.id)
  return { ok: true }
})
