/**
 * PATCH /api/org/vehicles/:id?slug= — change a car, or take it off the road and back (#1118). Its owners and admins,
 * with the version they read (409). A new type, number of seats or price waits for 82Brands on a partner's car it has
 * said yes to, and asks a host for two-step sign-in and a reason (D292, D326)
 */
export default defineEventHandler(async (event) => {
  const { org, user } = await requireFleet(event, { write: true })
  const id = routeId(event)
  return await changeVehicle(org, id, await readFleetBody(event, vehicleChangeBody, 'Check the car\'s details'), user.id)
})
