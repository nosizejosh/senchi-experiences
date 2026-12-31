import { requirePartnerAccess } from '../../../../../../booking/server/utils/partnerPortal'
import { readGateInput } from '../../../../utils/gateInput'
import { saveGate } from '../../../../utils/gates'
import { pinPage } from '../../../../utils/pinPage'

/** POST /api/partner/:slug/gate — the business pins its gate (#1307, D484): its owners and admins. It is for everything they do, except what a host has given a gate of its own */
export default defineEventHandler(async (event) => {
  const { org, user } = await requirePartnerAccess(event, { answer: true })
  const of = { kind: 'business', organizationId: org.id } as const
  await saveGate(of, await readGateInput(event), { as: 'partner', userId: user.id })
  return { canEdit: true, page: await pinPage(of, { business: org.name, place: null, town: null }) }
})
