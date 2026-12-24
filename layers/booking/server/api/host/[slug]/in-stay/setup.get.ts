import { requireHostAccess } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { inStaySetup } from '../../../../utils/inStayHost'

/**
 * GET /api/host/:slug/in-stay/setup — the host's owners and admins, or a
 * sys-admin (#66, D310): each flat with its QR code, and what is on the menu.
 * Members don't get the codes: a code opens a flat's menu page.
 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event, { write: true })
  setHeader(event, 'cache-control', 'private, no-store')
  return await inStaySetup(access.org.id)
})
