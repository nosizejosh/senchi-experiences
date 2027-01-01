import { guideLinks } from '../../../utils/guide'

/** GET /api/v1/guide — public (#1128, D515): the guide's places that can be booked, and never one that can't. Fields only through `v1GuidePlace()`. Empty while the guide is off */
export default defineEventHandler(async (event) => {
  setHeader(event, 'cache-control', 'public, max-age=60')
  const origin = geoSite(event).origin
  return { places: (await guideLinks()).places.flatMap(p => p.book ? [v1GuidePlace({ ...p, product: p.book }, origin)] : []) }
})
