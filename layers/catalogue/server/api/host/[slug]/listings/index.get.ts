/** GET /api/host/:slug/listings — what partners sent this host and it hasn't answered (#138, D292). The host's members and sys-admins */
export default defineEventHandler(async (event) => {
  const { org, canEdit } = await requireHostAccess(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return { canEdit, listings: await hostListings(org.id) }
})
