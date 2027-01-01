import { guideArea } from '../../../utils/guide'
import { guideParam, guideRead, notOnGuide } from '../../../utils/guideRoute'

/** GET /api/guide/in/:slug — public (#1128): one area's places, as GET /api/guide gives the first's */
export default defineEventHandler(async (event) => {
  guideRead(event)
  const slug = guideParam(event)
  return (slug && await guideArea(slug)) || (() => { throw notOnGuide() })()
})
