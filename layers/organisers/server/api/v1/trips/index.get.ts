import { listedTrips } from '../../../utils/openTrips'

/**
 * GET /api/v1/trips — public (#1066): the group trips people can join, as
 * their organisers' pages list them, soonest first and at most 50. The day,
 * the price a person, the places left and who runs it; never who is going, a
 * comment or where to meet (D416). Empty while organisers are off; a paused
 * organiser's trips are never here. Fields only through `v1Trip()`.
 */
export default defineEventHandler(async (event) => {
  setHeader(event, 'cache-control', 'public, max-age=60')
  const origin = geoSite(event).origin
  return { trips: (await listedTrips()).map(t => v1Trip(t, origin)) }
})
