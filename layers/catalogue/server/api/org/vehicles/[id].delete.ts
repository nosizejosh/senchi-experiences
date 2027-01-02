/** DELETE /api/org/vehicles/:id?slug= — the owner no longer has this car: off its list, its past trips kept (#1118). Its owners and admins */
export default defineEventHandler(async (event) => {
  const { org, user } = await requireFleet(event, { write: true })
  await retireVehicle(org, routeId(event), user.id)
  return { ok: true }
})
