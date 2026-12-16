import { v1Availability } from '../../utils/v1Read'

/**
 * GET /api/v1/availability — public (#118, D55): day by day for up to 14 days,
 * whether one published product is open for a group, its start times and the
 * group's price from the quote engine (D39). The rules are `v1Availability()`,
 * shared with the MCP server's check_availability (#120). Not a hold.
 */
export default defineEventHandler(async (event) => {
  const answer = await v1Availability(getQuery(event))
  setHeader(event, 'cache-control', 'no-store')
  return answer
})
