/** POST /api/org/vehicles/:id/papers?slug= — a car's insurance or roadworthy certificate, from the owner's own Files, and its last day (#1118, D166). Its owners and admins; a partner's counts once 82Brands has looked */
export default defineEventHandler(async (event) => {
  const { org, user } = await requireFleet(event, { write: 'papers' })
  const id = routeId(event)
  return await addCarPaper(org, id, await readFleetBody(event, paperBody, 'Choose the paper and its last day'), user.id)
})
