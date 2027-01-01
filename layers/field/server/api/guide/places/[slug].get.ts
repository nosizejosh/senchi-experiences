import { guideStory } from '../../../utils/guide'
import { guideParam, guideRead, notOnGuide } from '../../../utils/guideRoute'

/** GET /api/guide/places/:slug — public (#1128, D515): one place's story. One that can't be booked says its area and nearest town, and nothing nearer */
export default defineEventHandler(async (event) => {
  guideRead(event)
  const slug = guideParam(event)
  return (slug && await guideStory(slug)) || (() => { throw notOnGuide() })()
})
