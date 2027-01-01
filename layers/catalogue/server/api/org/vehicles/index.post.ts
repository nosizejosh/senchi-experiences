/** POST /api/org/vehicles?slug= — add a car (#1118). Its owners and admins; 422 names each thing that is wrong, 409 a plate already on the list */
export default defineEventHandler(async (event) => {
  const { org, user } = await requireFleet(event, { write: true })
  return await addVehicle(org, await readFleetBody(event, vehicleBody, 'Check the car\'s details'), user.id)
})
