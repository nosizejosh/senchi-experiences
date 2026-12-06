import { allowRequest, clientIp } from '~~/server/utils/rateLimit'

/**
 * The public read API (/api/v1, #118, D55): read-only, open to any site
 * (CORS *, no cookies), 120 requests a minute per address, and versioned.
 * The routes themselves only ever return published, guest-facing data.
 */
export default defineEventHandler((event) => {
  const path = event.path.split('?')[0] ?? ''
  if (!path.startsWith('/api/v1/') && path !== '/api/v1') return
  setResponseHeaders(event, {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    'X-API-Version': API_V1_VERSION
  })
  if (event.method === 'OPTIONS') {
    setResponseStatus(event, 204)
    return ''
  }
  if (event.method !== 'GET') {
    setResponseHeader(event, 'Allow', 'GET, OPTIONS')
    throw createError({ statusCode: 405, statusMessage: 'The public API is read-only.' })
  }
  if (!allowRequest(`api-v1:${clientIp(event)}`, 120, 60_000)) {
    setResponseHeader(event, 'Retry-After', 60)
    throw createError({ statusCode: 429, statusMessage: 'More than 120 requests a minute from this address. Wait a minute and try again.' })
  }
})
