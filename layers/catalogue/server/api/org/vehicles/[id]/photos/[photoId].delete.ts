/** DELETE /api/org/vehicles/:id/photos/:photoId?slug= — take a photo off a car, for good (#1118). Its owners and admins */
export default defineEventHandler(async (event) => {
  const { org, user } = await requireFleet(event, { write: true })
  await removeVehiclePhoto(org, routeId(event), routeId(event, 'photoId'), user.id)
  return { ok: true }
})
