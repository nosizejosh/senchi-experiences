import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { aiCaller } from '../../shared/utils/aiTraffic'

/**
 * The public API (/api/v1, #118, D55): open to any site (CORS *, no
 * cookies), 120 requests a minute per address, and versioned. Read-only
 * except the agent path (#119, D85): POST /quotes and POST /bookings. The
 * routes themselves only ever return published, guest-facing data, and a
 * booking only to the token it was made with.
 */
const WRITES = new Set(['/api/v1/quotes', '/api/v1/bookings'])
export default defineEventHandler((event) => {
  const path = event.path.split('?')[0] ?? ''
  if (!path.startsWith('/api/v1/') && path !== '/api/v1') return
  setResponseHeaders(event, {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': WRITES.has(path) ? 'POST, OPTIONS' : 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Idempotency-Key',
    'Access-Control-Max-Age': '86400',
    'X-API-Version': API_V1_VERSION
  })
  if (event.method === 'OPTIONS') {
    setResponseStatus(event, 204)
    return ''
  }
  const allowed = WRITES.has(path) ? 'POST' : 'GET'
  if (event.method !== allowed) {
    setResponseHeader(event, 'Allow', `${allowed}, OPTIONS`)
    throw createError({ statusCode: 405, statusMessage: allowed === 'POST' ? 'Send this as a POST.' : 'This part of the public API is read-only.' })
  }
  if (!allowRequest(`api-v1:${clientIp(event)}`, 120, 60_000)) {
    setResponseHeader(event, 'Retry-After', 60)
    throw createError({ statusCode: 429, statusMessage: 'More than 120 requests a minute from this address. Wait a minute and try again.' })
  }
  // Which assistant calls the API, by its user agent, counted by month (#122, D113); the request doesn't wait for it
  void countAi('api', aiCaller(getRequestHeader(event, 'user-agent')))
})
