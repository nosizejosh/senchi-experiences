/**
 * GET /api/host/:slug/checks — partner checks that have run out or run out
 * within 30 days, for Home (#136, D167): the partner, the check, the day,
 * the products that need it and how many booked stops fall after it.
 * The host's members, or a sys-admin.
 */
export default defineEventHandler(async (event) => {
  const { org } = await requireHostAccess(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return await checksDue(org.id)
})
