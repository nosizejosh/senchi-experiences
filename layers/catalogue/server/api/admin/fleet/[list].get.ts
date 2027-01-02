import { requireSysAdmin } from '~~/layers/payments/server/utils/requireSysAdmin'

/** GET /api/admin/fleet/:list — the types of vehicle, or each country's cities and regions, with the version read and who changed it (#1118, D528). Sys-admins */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  const list = fleetListOf(event)
  return { ...await fleetList(list, true), history: await fleetListHistory(list) }
})
