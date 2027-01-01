import { requireSysAdmin } from '~~/layers/payments/server/utils/requireSysAdmin'

/** GET /api/admin/vehicles — what car owners wait for 82Brands to look at, the longest first (#1118, D527). Sys-admins */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return { owners: await fleetWaiting() }
})
