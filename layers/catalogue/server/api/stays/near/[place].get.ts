import { rulesNow } from '~~/server/utils/ruleSettings'
import { ROAD_RULES } from '../../../../shared/utils/plannerRules'
import { stayPlaces, staysFrom } from '../../../utils/staysNear'

/**
 * GET /api/stays/near/:place — public (#1270, D469): what a /stays/near page
 * shows. `place` is one of our own addresses (a town with a stay, or a place
 * to start from), never where a guest is; anything else is 404. The same
 * published records as the sitemap; no dates, no guest data.
 */
export default defineEventHandler(async (event) => {
  const [{ experiences }, road] = await Promise.all([loadGeoRecords(), rulesNow(ROAD_RULES)])
  const places = stayPlaces(experiences, road)
  const place = places.find(p => p.slug === getRouterParam(event, 'place'))
  if (!place) throw createError({ statusCode: 404, statusMessage: 'We don\'t have that place yet' })
  const near = staysFrom(experiences, place, road)
  setHeader(event, 'cache-control', 'public, max-age=300')
  return {
    ...place,
    reach: road.reachMinutes,
    stays: near.map(({ stay: e, town, minutes }) => ({ slug: e.slug, name: e.name, partnerName: e.partnerName, town, minutes, guestPricePesewas: e.guestPricePesewas, ...(e.priceFrom ? { priceFrom: true } : {}), priceBasis: e.priceBasis, photo: e.photos[0] ?? null })),
    unplaced: experiences.filter(e => e.kind === 'stay_night').length - near.length,
    others: places.filter(p => p.slug !== place.slug).map(({ slug, name }) => ({ slug, name }))
  }
})
