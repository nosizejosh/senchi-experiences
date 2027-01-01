/** GET /api/org/vehicles/:id?slug= — one car, and how what it is sold as has changed (#1118). Its members and sys-admins; another owner's is 404 */
export default defineEventHandler(async (event) => {
  const { org, canEdit, canPaper, applicant } = await requireFleet(event)
  const id = routeId(event)
  const { cars, choices: _choices, ...rest } = await fleetView(org, applicant?.homeArea)
  const car = cars.find(c => c.id === id)
  if (!car) throw createError({ statusCode: 404, statusMessage: 'That car isn\'t on this list' })
  return { canEdit, canPaper, applying: applicant?.status ?? null, ...rest, car, history: await soldHistory(id, rest.types) }
})
