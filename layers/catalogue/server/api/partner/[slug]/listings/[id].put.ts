/** PUT /api/partner/:slug/listings/:id — save it, finished or not, while it is a draft or was sent back (#138). Its owners and admins */
export default defineEventHandler(async (event) => {
  const { org } = await requireListingAccess(event, { write: true })
  return await saveListing(org.id, routeId(event), await readListing(event))
})
