/** POST /api/partner/:slug/listings/:id/withdraw — take it back before the host answers (#138) */
export default defineEventHandler(async (event) => {
  const { org } = await requireListingAccess(event, { write: true })
  return await withdrawListing(org.id, routeId(event))
})
