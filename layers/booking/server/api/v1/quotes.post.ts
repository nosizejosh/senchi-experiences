import { clientIp } from '~~/server/utils/rateLimit'
import { agentQuote } from '../../utils/agentPath'

/**
 * POST /api/v1/quotes — public, the agent path's first step (#119, D34, D85).
 * The same pricing as the planner; the rules are `agentQuote()`, shared with
 * the MCP server's build_quote (#120). Nothing is held.
 */
export default defineEventHandler(async (event) => {
  const body = await readBody(event).catch(() => null)
  try {
    const answer = await agentQuote(body, clientIp(event), geoSite(event).origin)
    setHeader(event, 'cache-control', 'no-store')
    return answer
  }
  catch (err) {
    if ((err as { statusCode?: number }).statusCode === 429) setResponseHeader(event, 'Retry-After', 60)
    throw err
  }
})
