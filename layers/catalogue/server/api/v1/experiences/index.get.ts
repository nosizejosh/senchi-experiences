import { v1Experiences } from '../../../utils/v1Read'

/** GET /api/v1/experiences — public (#118): published experiences and stays, optionally of one kind (`v1Experiences()`, shared with MCP, #120) */
export default defineEventHandler(async (event) => {
  const answer = await v1Experiences(getQuery(event).kind, geoSite(event).origin)
  setHeader(event, 'cache-control', 'public, max-age=300')
  return answer
})
