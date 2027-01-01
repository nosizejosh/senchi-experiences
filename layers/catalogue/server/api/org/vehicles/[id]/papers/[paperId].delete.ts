/** DELETE /api/org/vehicles/:id/papers/:paperId?slug= — take a paper off a car; kept, never destroyed (#1118, D166). Its owners and admins */
export default defineEventHandler(async (event) => {
  const { org, user } = await requireFleet(event, { write: 'papers' })
  await removeCarPaper(org, routeId(event), routeId(event, 'paperId'), user.id)
  return { ok: true }
})
