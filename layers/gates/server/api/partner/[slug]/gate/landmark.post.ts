import { requirePartnerAccess } from '../../../../../../booking/server/utils/partnerPortal'
import { readLandmarkPin } from '../../../../utils/gateInput'
import { pinLandmark, pinPage } from '../../../../utils/pinPage'

/** POST /api/partner/:slug/gate/landmark — the landmark's own pin, when they next pass it: its owners and admins */
export default defineEventHandler(async (event) => {
  const { org, user } = await requirePartnerAccess(event, { answer: true })
  const of = { kind: 'business', organizationId: org.id } as const
  await pinLandmark(of, await readLandmarkPin(event), { as: 'partner', userId: user.id })
  return { canEdit: true, page: await pinPage(of, { business: org.name, place: null, town: null }) }
})
