import { requireMoneyAdmin } from '../../../../../../../payments/server/utils/requireSysAdmin'
import { idIn, sponsorAsk } from '../../../../../utils/sponsorAsk'
import { switchSponsor } from '../../../../../utils/sponsorData'

/** POST /api/admin/hunts/sponsors/:id/switch — a sys-admin with two-step sign-in lets a sponsor's words and logo be seen, or takes them away, with a reason (#1114), as for a host's brand (D304) */
export default defineEventHandler(async (event) => {
  const user = await requireMoneyAdmin(event)
  const id = idIn(event)
  const { on, reason } = sponsorAsk('switch', await readBody(event).catch(() => null))
  return await switchSponsor(id, on, reason, user.id)
})
