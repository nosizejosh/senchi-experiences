/**
 * The MCP server's protocol (#120, D152): JSON-RPC over Streamable HTTP, one
 * POST per message, answered with a single JSON object (never a stream).
 * Stateless: no sessions, no server-to-client requests, so any instance can
 * answer any call.
 *
 * Dual-era, as the 2026-07-28 revision describes:
 * - modern clients (2026-07-28) put the version in each request's `_meta` and
 *   mirror it, the method and the tool's name in headers, which must match
 *   the body (400, HeaderMismatch -32020); an unknown version is 400 with
 *   UnsupportedProtocolVersion (-32022) listing ours; server/discover answers;
 * - legacy clients (2025-03-26 to 2025-11-25) open with `initialize`, which
 *   answers without a session id, then call tools/list and tools/call.
 *
 * Pure: no Nitro, no database. The tools and what they do come in through
 * `McpServer`; `tests/unit/booking/mcp.test.ts` drives it directly.
 */

export const MODERN_VERSIONS = ['2026-07-28'] as const
export const LEGACY_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'] as const
export const SUPPORTED_VERSIONS: readonly string[] = [...MODERN_VERSIONS, ...LEGACY_VERSIONS]

const META_VERSION = 'io.modelcontextprotocol/protocolVersion'
const META_SERVER = 'io.modelcontextprotocol/serverInfo'

/** JSON-RPC and MCP error codes */
export const RPC = {
  parse: -32700,
  invalidRequest: -32600,
  methodNotFound: -32601,
  invalidParams: -32602,
  internal: -32603,
  tooMany: -32000,
  headerMismatch: -32020,
  unsupportedVersion: -32022
} as const

export interface McpToolDef {
  name: string
  title: string
  description: string
  inputSchema: Record<string, unknown>
  annotations: { readOnlyHint: boolean, destructiveHint?: boolean, idempotentHint?: boolean, openWorldHint?: boolean }
}

/** What a tool may throw for the agent to read: the API's own status and sentence (an H3 error has both) */
export interface ToolFailure { statusCode?: number, statusMessage?: string, message?: string, data?: unknown }

export interface McpServer<Ctx> {
  info: { name: string, title: string, version: string }
  instructions: string
  tools: McpToolDef[]
  /** Runs a tool; throws a `ToolFailure` for an answer the agent should read (bad arguments, 404, 409, limits) */
  call: (name: string, args: Record<string, unknown>, ctx: Ctx) => Promise<unknown>
  /** Called once per tools/call that reaches a known tool, before it runs (counting, #413) */
  onToolCall?: (name: string, ctx: Ctx) => void
  /** Called with anything a tool throws that isn't a refusal (a 5xx or a bug), for the log; the agent gets an apology */
  onError?: (name: string, error: unknown) => void
}

export interface McpHttpResponse {
  status: number
  body?: unknown
}

type Id = string | number | null
const reply = (id: Id, result: unknown) => ({ jsonrpc: '2.0' as const, id, result })
const fail = (id: Id, code: number, message: string, data?: unknown) => ({ jsonrpc: '2.0' as const, id, error: { code, message, ...(data === undefined ? {} : { data }) } })

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** A header value as the client sent it, with the Base64 sentinel (`=?base64?…?=`) decoded */
export function headerValue(raw: string | undefined): string | undefined {
  if (raw == null) return undefined
  const m = /^=\?base64\?([A-Za-z0-9+/=]*)\?=$/.exec(raw)
  if (!m) return raw
  try {
    return Buffer.from(m[1]!, 'base64').toString('utf8')
  }
  catch {
    return undefined
  }
}

/** One message, as the route hands it over: the parsed body (or `undefined` when it wasn't JSON) and the request's headers, lower-cased */
export async function handleMcpMessage<Ctx>(server: McpServer<Ctx>, body: unknown, headers: Record<string, string | undefined>, ctx: Ctx): Promise<McpHttpResponse> {
  if (body === undefined) return { status: 400, body: fail(null, RPC.parse, 'The body is not JSON. Send one JSON-RPC 2.0 message.') }
  if (Array.isArray(body)) {
    // 2025-03-26 allowed batches and its clients send no version header; later revisions dropped them
    if (headers['mcp-protocol-version'] || !body.length || body.length > 20) return { status: 400, body: fail(null, RPC.invalidRequest, 'Send one JSON-RPC message per request; batches are only for 2025-03-26 clients, at most 20 messages.') }
    const answers: unknown[] = []
    for (const m of body) {
      if (Array.isArray(m)) { answers.push(fail(null, RPC.invalidRequest, 'A batch can\'t hold a batch.')); continue }
      const r = await handleMcpMessage(server, m, headers, ctx)
      if (r.body !== undefined) answers.push(r.body)
    }
    return answers.length ? { status: 200, body: answers } : { status: 202 }
  }
  if (!isObject(body) || body.jsonrpc !== '2.0') return { status: 400, body: fail(null, RPC.invalidRequest, 'Send a JSON-RPC 2.0 message: {"jsonrpc":"2.0","id":1,"method":"tools/list"}.') }

  // A notification (no id), or a response to us (we never ask): accepted, nothing to say
  const hasId = 'id' in body && (typeof body.id === 'string' || typeof body.id === 'number')
  if (typeof body.method !== 'string') return hasId ? { status: 400, body: fail(body.id as Id, RPC.invalidRequest, 'A request needs a method.') } : { status: 202 }
  if (!hasId) return { status: 202 }

  const id = body.id as Id
  const method = body.method
  const params = isObject(body.params) ? body.params : {}
  const meta = isObject(params._meta) ? params._meta : {}
  const headerVersion = headers['mcp-protocol-version']

  // Which era: a version in _meta is a modern request; anything else is legacy, after initialize
  const modernVersion = typeof meta[META_VERSION] === 'string' ? meta[META_VERSION] as string : undefined
  const modern = modernVersion !== undefined && method !== 'initialize'

  if (modern) {
    if (headerVersion !== modernVersion) {
      return { status: 400, body: fail(id, RPC.headerMismatch, `Header mismatch: MCP-Protocol-Version ${headerVersion ? `'${headerVersion}'` : 'is missing; it'} must match _meta's '${modernVersion}'.`) }
    }
    if (!(MODERN_VERSIONS as readonly string[]).includes(modernVersion)) {
      // Versions before 2026-07-28 aren't sent in _meta (they start with initialize), so naming one there gets the modern list
      const supported = (LEGACY_VERSIONS as readonly string[]).includes(modernVersion) ? MODERN_VERSIONS : SUPPORTED_VERSIONS
      return { status: 400, body: fail(id, RPC.unsupportedVersion, 'Unsupported protocol version', { supported, requested: modernVersion }) }
    }
    if (headers['mcp-method'] !== method) {
      return { status: 400, body: fail(id, RPC.headerMismatch, `Header mismatch: Mcp-Method ${headers['mcp-method'] ? `'${headers['mcp-method']}'` : 'is missing; it'} must match the method '${method}'.`) }
    }
    if (method === 'tools/call') {
      const name = headerValue(headers['mcp-name'])
      if (name !== params.name) return { status: 400, body: fail(id, RPC.headerMismatch, `Header mismatch: Mcp-Name ${name ? `'${name}'` : 'is missing; it'} must match the tool's name.`) }
    }
  }
  else if (headerVersion && (MODERN_VERSIONS as readonly string[]).includes(headerVersion)) {
    // A 2026-07-28 header must match _meta, and this request has none
    return { status: 400, body: fail(id, RPC.headerMismatch, `Header mismatch: MCP-Protocol-Version '${headerVersion}' needs io.modelcontextprotocol/protocolVersion in params._meta.`) }
  }
  else if (headerVersion && method !== 'initialize' && !SUPPORTED_VERSIONS.includes(headerVersion)) {
    // A legacy client names its negotiated version in the header (2025-06-18 on); one we don't speak is 400
    return { status: 400, body: fail(id, RPC.unsupportedVersion, 'Unsupported protocol version', { supported: SUPPORTED_VERSIONS, requested: headerVersion }) }
  }

  // Modern results say they're complete and who answered; legacy ones stay as those revisions define them
  const done = (result: Record<string, unknown>) => ({ status: 200, body: reply(id, modern ? { resultType: 'complete', ...result, _meta: { [META_SERVER]: { name: server.info.name, version: server.info.version } } } : result) })
  const capabilities = { tools: { listChanged: false } }

  switch (method) {
    case 'initialize': {
      const asked = typeof params.protocolVersion === 'string' ? params.protocolVersion : ''
      const protocolVersion = (LEGACY_VERSIONS as readonly string[]).includes(asked) ? asked : LEGACY_VERSIONS[0]
      return { status: 200, body: reply(id, { protocolVersion, capabilities, serverInfo: server.info, instructions: server.instructions }) }
    }
    case 'server/discover':
      return done({ supportedVersions: SUPPORTED_VERSIONS, capabilities, instructions: server.instructions, ttlMs: 3_600_000, cacheScope: 'public' })
    case 'ping':
      // 2026-07-28 removed ping
      if (modern) break
      return done({})
    case 'tools/list':
      return done(modern ? { tools: server.tools, ttlMs: 3_600_000, cacheScope: 'public' } : { tools: server.tools })
    case 'tools/call': {
      const name = params.name
      const tool = typeof name === 'string' ? server.tools.find(t => t.name === name) : undefined
      if (!tool) return { status: 200, body: fail(id, RPC.invalidParams, `Unknown tool${typeof name === 'string' ? ` '${name.slice(0, 60)}'` : ''}. Call tools/list for the tools.`) }
      if (params.arguments !== undefined && !isObject(params.arguments)) return { status: 200, body: fail(id, RPC.invalidParams, 'arguments must be an object.') }
      server.onToolCall?.(tool.name, ctx)
      return done(await runTool(server, tool.name, (params.arguments ?? {}) as Record<string, unknown>, ctx))
    }
  }
  // Modern servers answer an unknown method with 404 so clients can tell it from a missing endpoint
  return { status: modern ? 404 : 200, body: fail(id, RPC.methodNotFound, `Method not found: ${method.slice(0, 60)}`) }
}

/** The log line for a tool that broke: its name and the error's first line, never the arguments or what follows (a stack, a query's values) */
export function mcpErrorLine(name: string, e: unknown): string {
  const first = String((e as Error)?.message ?? e).split('\n')[0] ?? ''
  return `[mcp] ${name.slice(0, 60)} failed: ${first.slice(0, 160)}`
}

/**
 * A tool's answer: its JSON as text (for any client) and as structuredContent.
 * A refusal the agent can act on (bad arguments, not found, a full day, a
 * limit) is a result with isError, carrying the API's status and sentence, so
 * the model reads it and tries again; anything else is a plain apology.
 */
async function runTool<Ctx>(server: McpServer<Ctx>, name: string, args: Record<string, unknown>, ctx: Ctx): Promise<Record<string, unknown>> {
  try {
    const out = await server.call(name, args, ctx)
    return { content: [{ type: 'text', text: JSON.stringify(out) }], structuredContent: out, isError: false }
  }
  catch (e) {
    const f = (e ?? {}) as ToolFailure
    const status = typeof f.statusCode === 'number' ? f.statusCode : 500
    const known = status >= 400 && status < 500
    const message = known ? String(f.statusMessage || f.message || 'Refused') : 'Something went wrong on our side. Try again in a minute.'
    const error = { statusCode: status, message, ...(status === 429 ? { retryAfterSeconds: 60 } : {}), ...(known && isObject(f.data) ? { data: f.data } : {}) }
    if (!known) server.onError?.(name, e)
    return { content: [{ type: 'text', text: `${message} (${status})` }], structuredContent: { error }, isError: true }
  }
}
