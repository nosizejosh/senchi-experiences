import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { getAuthSession } from '~~/server/utils/auth'
import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { handleMcpMessage, RPC } from '../mcp/protocol'
import { senchiMcp, type McpContext } from '../mcp/run'

/**
 * /mcp — the MCP server (#120, D152, docs/code/31-public-api.md): public by
 * design, like /api/v1, whose rules its tools share. Streamable HTTP: one
 * JSON-RPC message per POST, answered with one JSON object; no sessions and
 * no GET stream (405). Open to any site with no credentials (CORS *), so a
 * public client needs no key; reads hold nothing, and the one write is the
 * agent path's 15-minute hold. 120 requests a minute per address, shared
 * with /api/v1, then the agent path's own limits.
 */
const MAX_BODY = 64 * 1024

export default defineEventHandler(async (event) => {
  setResponseHeaders(event, {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Accept, MCP-Protocol-Version, Mcp-Method, Mcp-Name, Mcp-Session-Id, Last-Event-ID',
    'Access-Control-Max-Age': '86400',
    'Cache-Control': 'no-store'
  })
  if (event.method === 'OPTIONS') return sendNoContent(event, 204)
  if (event.method !== 'POST') {
    setResponseHeader(event, 'Allow', 'POST, OPTIONS')
    setResponseStatus(event, 405)
    return { jsonrpc: '2.0', id: null, error: { code: RPC.invalidRequest, message: 'Send each JSON-RPC message as a POST. This server has no event stream and no sessions.' } }
  }
  const ip = clientIp(event)
  if (!allowRequest(`api-v1:${ip}`, 120, 60_000)) {
    setResponseHeader(event, 'Retry-After', 60)
    setResponseStatus(event, 429)
    return { jsonrpc: '2.0', id: null, error: { code: RPC.tooMany, message: 'More than 120 requests a minute from this address. Wait a minute and try again.' } }
  }
  const tooLarge = () => {
    setResponseStatus(event, 413)
    return { jsonrpc: '2.0', id: null, error: { code: RPC.invalidRequest, message: 'The message is too large: keep it under 64 KB.' } }
  }
  // Refused before reading when the length says so; counted in bytes after
  if (Number(getRequestHeader(event, 'content-length') ?? 0) > MAX_BODY) return tooLarge()
  const raw = await readRawBody(event, 'utf8').catch(() => undefined)
  if (raw && Buffer.byteLength(raw) > MAX_BODY) return tooLarge()
  let body: unknown
  try {
    body = raw ? JSON.parse(raw) : undefined
  }
  catch {
    body = undefined
  }
  const site = geoSite(event).origin
  // Any site may call, with no credentials. A browser request from another site never counts as a signed-in sys-admin
  const fromElsewhere = !!getRequestHeader(event, 'origin') && getRequestHeader(event, 'origin') !== site
  const ctx: McpContext = {
    ip,
    origin: site,
    userAgent: getRequestHeader(event, 'user-agent'),
    isAdmin: async () => {
      if (fromElsewhere) return false
      const session = await getAuthSession(event).catch(() => null)
      return !!session?.user && isSystemAdmin((session.user as { role?: string }).role)
    }
  }
  const answer = await handleMcpMessage(await senchiMcp(), body, getRequestHeaders(event), ctx)
  if (answer.body === undefined) return sendNoContent(event, answer.status)
  setResponseStatus(event, answer.status)
  return answer.body
})
