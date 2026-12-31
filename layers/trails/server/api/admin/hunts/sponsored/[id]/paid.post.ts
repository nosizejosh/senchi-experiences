import { requireMoneyAdmin } from '../../../../../../../payments/server/utils/requireSysAdmin'
import { idIn, sponsorAsk } from '../../../../../utils/sponsorAsk'
import { sponsorPaid } from '../../../../../utils/sponsorData'

/** POST /api/admin/hunts/sponsored/:id/paid — a sys-admin with two-step sign-in writes down that the sponsor's transfer arrived, having seen it (#1114). It moves no money */
export default defineEventHandler(async (event) => {
  const user = await requireMoneyAdmin(event)
  const id = idIn(event)
  await sponsorPaid(id, sponsorAsk('paid', await readBody(event).catch(() => null)), user.id)
  return { ok: true }
})
