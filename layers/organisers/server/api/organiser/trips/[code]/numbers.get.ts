import { ownedTrip } from '../../../../utils/ownedTrip'
import { sharedNumbers } from '../../../../utils/openTrips'

/**
 * GET /api/organiser/trips/:code/numbers — first names and numbers of the
 * travellers who ticked that this organiser may have theirs (#892, D417):
 * only the trip's own live organiser, until some days after the trip (410).
 * Audited with a count, never a number; never cached or logged.
 */
export default defineEventHandler(async (event) => {
  const { g, org, user } = await ownedTrip(event)
  return { people: await sharedNumbers(g, org, user.id) }
})
