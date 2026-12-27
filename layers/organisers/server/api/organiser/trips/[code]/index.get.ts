import { ownedTrip } from '../../../../utils/ownedTrip'
import { tripSettings } from '../../../../utils/openTrips'

/** GET /api/organiser/trips/:code — a trip's joining settings, for the live organiser who runs it (#892, D416): 401, 403, or 404 for anyone else's */
export default defineEventHandler(async (event) => {
  const { g } = await ownedTrip(event)
  return await tripSettings(g)
})
