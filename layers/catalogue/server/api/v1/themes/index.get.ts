import { v1Themes } from '../../../utils/v1Read'

/** GET /api/v1/themes — public (#118): every bookable or coming-soon occasion (`v1Themes()`, shared with MCP, #120) */
export default defineEventHandler(async (event) => {
  setHeader(event, 'cache-control', 'public, max-age=300')
  return v1Themes(geoSite(event).origin)
})
