/** GET /api/org/ride-terms?slug= — what an owner's trips cost: where its cars start, how far they go, empty kilometres and fixed prices, with what waits for 82Brands (#1121, D531). Its members and sys-admins */
export default defineEventHandler(async (event) => {
  const { org, canEdit } = await requireFleet(event)
  return { canEdit, ...await termsView(org) }
})
