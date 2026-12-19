import { requireHostAccess } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { listAccounts } from '../../../../utils/corporate'

/**
 * GET /api/host/:slug/companies — the host's companies (#63, D223): name,
 * TIN, active, the rate card in force today, bookings and invoices in force.
 * The host's members, or a sys-admin. No billing email in the list.
 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return { companies: await listAccounts(access.org.id), canEdit: access.canEdit }
})
