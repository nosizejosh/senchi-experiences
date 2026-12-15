import { cspReportLine } from '../utils/csp'
import { allowRequest, clientIp } from '../utils/rateLimit'

/**
 * Where browsers send content-security-policy violations (D109, #51).
 * Public by design: a browser reports without signing in. It stores nothing
 * and logs one line per report with no query string, no full blocked URL and
 * nothing about the visitor (server/utils/csp.ts), so a blocked script on
 * staging shows in the Railway log. Small bodies only, 20 a minute per IP.
 */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`csp:${clientIp(event)}`, 20, 60_000)) {
    setResponseStatus(event, 204)
    return null
  }
  // Browsers always send a length; anything without one, or too long, isn't read
  const length = Number(getRequestHeader(event, 'content-length'))
  if (!Number.isFinite(length) || length <= 0 || length > 8192) {
    setResponseStatus(event, 204)
    return null
  }
  const raw = await readRawBody(event, 'utf8')
  if (raw && raw.length <= 8192) {
    try {
      const line = cspReportLine(JSON.parse(raw))
      if (line) console.warn(line)
    } catch { /* not JSON: ignore */ }
  }
  setResponseStatus(event, 204)
  return null
})
