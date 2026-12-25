/** GET /api/partner/:slug/products/:id/schedule — when one of the partner's products runs, its closed dates and what is booked, in numbers only (#745, D325). Its members and sys-admins; another partner's product is 404 */
export default defineEventHandler(async (event) => {
  const { org, canAnswer } = await requireListingAccess(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return { canEdit: canAnswer, ...await partnerScheduleView(org.id, routeId(event)) }
})
