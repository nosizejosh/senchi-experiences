import { v1Stays } from '../../../utils/v1Read'

/** GET /api/v1/stays — public (#1270, D469): published stays, nearest first from `near` and within `within_minutes` by road (`v1Stays()`, shared with MCP) */
export default defineEventHandler(async (event) => {
  const answer = await v1Stays(getQuery(event), geoSite(event).origin)
  setHeader(event, 'cache-control', 'public, max-age=300')
  return answer
})
