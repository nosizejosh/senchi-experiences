/** GET /api/partner/:slug/listings/:id — one of the partner's own listings; another partner's is 404 (#138) */
export default defineEventHandler(async (event) => {
  const { org, canAnswer } = await requireListingAccess(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return { canEdit: canAnswer, ...await partnerListingView(org.id, routeId(event)) }
})
