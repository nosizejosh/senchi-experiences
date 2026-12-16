import { agentBookingStatus } from '../../../utils/agentPath'

/**
 * GET /api/v1/bookings/:code?token=… — public with the booking's status
 * token, the agent path's status (#119, D85). The rules are
 * `agentBookingStatus()`, shared with the MCP server's get_booking_status
 * (#120): a wrong code or token both answer 404. Never the contact details.
 */
export default defineEventHandler(async (event) => {
  const answer = await agentBookingStatus(getRouterParam(event, 'code'), getQuery(event).token, geoSite(event).origin)
  setHeader(event, 'cache-control', 'no-store')
  return answer
})
