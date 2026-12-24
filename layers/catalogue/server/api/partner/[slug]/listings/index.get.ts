/** GET /api/partner/:slug/listings — the partner's products, its own listings and the hosts it can write for (#138, D292). Its members and sys-admins; no guest price or margin (D169) */
export default defineEventHandler(async (event) => {
  const { org, canAnswer } = await requireListingAccess(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return { canEdit: canAnswer, ...await partnerListings(org.id) }
})
