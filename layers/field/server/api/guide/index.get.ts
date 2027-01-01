import { guideArea } from '../../utils/guide'
import { guideRead, notOnGuide } from '../../utils/guideRoute'

/** GET /api/guide — public (#1128, D514): the way in, at the area with most to book. 404 while the guide is off. Never a contact, a rate, a pin or the way to a place that can't be booked (D515) */
export default defineEventHandler(async (event) => {
  guideRead(event)
  return await guideArea() ?? (() => { throw notOnGuide() })()
})
