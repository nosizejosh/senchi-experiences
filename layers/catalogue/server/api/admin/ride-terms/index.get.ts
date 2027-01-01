import { requireSysAdmin } from '~~/layers/payments/server/utils/requireSysAdmin'

/** GET /api/admin/ride-terms — what owners say their trips cost that waits for 82Brands' yes, the longest first (#1121, D531). Sys-admins */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return { waiting: await termsWaiting() }
})
