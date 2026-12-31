/** DELETE /api/partner/:slug/products/:id/closed/:exId — open a date the partner closed itself; the host is told (#745, D325). One the host closed is 404. Its owners and admins */
export default defineEventHandler(async (event) => {
  const { org, user } = await requireListingAccess(event, { write: true })
  return { canEdit: true, ...await openPartnerDate(org, routeId(event), routeId(event, 'exId'), user.id) }
})
