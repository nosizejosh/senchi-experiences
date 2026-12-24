import { requireHostAccess } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { hostDay } from '../../../../utils/inStayHost'

/**
 * GET /api/host/:slug/in-stay/day — the host's members, or a sys-admin (#66,
 * D312): today and tomorrow for the host app, which keeps this answer on the
 * phone. First names, flats, what and when; no phone, email or booking code.
 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return { host: access.org.name, ...await hostDay(access.org.id, access.user, access.canEdit) }
})
