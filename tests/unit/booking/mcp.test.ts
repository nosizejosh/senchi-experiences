/**
 * The MCP server's protocol and tools (#120, D152): both eras, header checks,
 * refusals as tool errors, and tool arguments taken from v1's own OpenAPI
 * description. The tools' behaviour is v1's (scripts/mcp-check.mjs runs them
 * against a real server).
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { handleMcpMessage, headerValue, LEGACY_VERSIONS, mcpErrorLine, MODERN_VERSIONS, type McpServer, RPC, SUPPORTED_VERSIONS } from '../../../layers/booking/server/mcp/protocol'
import { openApiSpec } from '../../../layers/catalogue/shared/utils/apiV1'
import { mcpInstructions, mcpServerInfo, mcpTools, searchExperiences } from '../../../layers/booking/server/mcp/tools'

const BRAND = { name: 'Show Up And Go', short: 'ShowUpGo', tagline: '' }

type Ctx = { calls: string[] }
const tools = mcpTools()

function server(call: McpServer<Ctx>['call'] = async name => ({ ok: name })): McpServer<Ctx> {
  return { info: mcpServerInfo(BRAND), instructions: mcpInstructions(BRAND), tools, call, onToolCall: (name, ctx) => ctx.calls.push(name) }
}
const ctx = (): Ctx => ({ calls: [] })
const rpc = (method: string, params?: Record<string, unknown>, id: number | string = 1) => ({ jsonrpc: '2.0', id, method, ...(params ? { params } : {}) })
const modernMeta = { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientInfo': { name: 'test', version: '1' }, 'io.modelcontextprotocol/clientCapabilities': {} }
const modernHeaders = (method: string, name?: string) => ({ 'mcp-protocol-version': '2026-07-28', 'mcp-method': method, ...(name ? { 'mcp-name': name } : {}) })
type Json = Record<string, unknown> & { [k: string]: any } // eslint-disable-line @typescript-eslint/no-explicit-any -- answers are read field by field
const body = (r: { body?: unknown }) => r.body as { id?: unknown, result?: Json, error?: { code: number, message: string, data?: unknown } }

describe('legacy clients (initialize first, 2025-03-26 to 2025-11-25)', () => {
  it('initialize answers the version asked for, our tools capability and no session', async () => {
    for (const v of LEGACY_VERSIONS) {
      const r = await handleMcpMessage(server(), rpc('initialize', { protocolVersion: v, capabilities: {}, clientInfo: { name: 'x', version: '1' } }), {}, ctx())
      expect(r.status).toBe(200)
      expect(body(r).result).toMatchObject({ protocolVersion: v, capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'senchi-experiences' } })
      expect(body(r).result!.instructions).toContain('paymentUrl')
    }
  })
  it('a version we don\'t know gets our newest legacy one', async () => {
    const r = await handleMcpMessage(server(), rpc('initialize', { protocolVersion: '2024-11-05' }), {}, ctx())
    expect(body(r).result!.protocolVersion).toBe('2025-11-25')
  })
  it('the initialized notification is accepted with 202 and no body', async () => {
    const r = await handleMcpMessage(server(), { jsonrpc: '2.0', method: 'notifications/initialized' }, {}, ctx())
    expect(r).toEqual({ status: 202 })
  })
  it('tools/list and tools/call work with or without the header, with no modern fields', async () => {
    for (const headers of [{}, { 'mcp-protocol-version': '2025-06-18' }]) {
      const list = await handleMcpMessage(server(), rpc('tools/list'), headers, ctx())
      expect(body(list).result!.tools.map((t: { name: string }) => t.name)).toEqual(tools.map(t => t.name))
      expect(body(list).result!.resultType).toBeUndefined()
      const c = ctx()
      const r = await handleMcpMessage(server(), rpc('tools/call', { name: 'list_occasions', arguments: {} }), headers, c)
      expect(body(r).result).toEqual({ content: [{ type: 'text', text: '{"ok":"list_occasions"}' }], structuredContent: { ok: 'list_occasions' }, isError: false })
      expect(c.calls).toEqual(['list_occasions'])
    }
  })
  it('a header version we don\'t speak is 400 and lists ours', async () => {
    const r = await handleMcpMessage(server(), rpc('tools/list'), { 'mcp-protocol-version': '2099-01-01' }, ctx())
    expect(r.status).toBe(400)
    expect(body(r).error).toMatchObject({ code: RPC.unsupportedVersion, data: { supported: SUPPORTED_VERSIONS, requested: '2099-01-01' } })
  })
})

describe('modern clients (2026-07-28: _meta and headers on every request)', () => {
  it('server/discover lists every version we speak, with who we are', async () => {
    const r = await handleMcpMessage(server(), rpc('server/discover', { _meta: modernMeta }), modernHeaders('server/discover'), ctx())
    expect(r.status).toBe(200)
    expect(body(r).result).toMatchObject({ resultType: 'complete', supportedVersions: ['2026-07-28', '2025-11-25', '2025-06-18', '2025-03-26'], capabilities: { tools: {} }, cacheScope: 'public' })
    expect(body(r).result!._meta['io.modelcontextprotocol/serverInfo']).toEqual({ name: 'senchi-experiences', version: mcpServerInfo(BRAND).version })
  })
  it('tools/list is cacheable and complete', async () => {
    const r = await handleMcpMessage(server(), rpc('tools/list', { _meta: modernMeta }), modernHeaders('tools/list'), ctx())
    expect(body(r).result).toMatchObject({ resultType: 'complete', ttlMs: 3_600_000, cacheScope: 'public' })
    expect(body(r).result!.tools).toHaveLength(tools.length)
  })
  it('tools/call needs Mcp-Name to match the tool, Base64 sentinel decoded', async () => {
    const call = rpc('tools/call', { name: 'list_occasions', arguments: {}, _meta: modernMeta })
    let r = await handleMcpMessage(server(), call, modernHeaders('tools/call', 'list_occasions'), ctx())
    expect(body(r).result).toMatchObject({ resultType: 'complete', isError: false })
    r = await handleMcpMessage(server(), call, modernHeaders('tools/call', `=?base64?${Buffer.from('list_occasions').toString('base64')}?=`), ctx())
    expect(r.status).toBe(200)
    r = await handleMcpMessage(server(), call, modernHeaders('tools/call', 'get_occasion'), ctx())
    expect([r.status, body(r).error!.code]).toEqual([400, RPC.headerMismatch])
    r = await handleMcpMessage(server(), call, modernHeaders('tools/call'), ctx())
    expect([r.status, body(r).error!.code]).toEqual([400, RPC.headerMismatch])
  })
  it('a missing or different version or method header is a header mismatch', async () => {
    const list = rpc('tools/list', { _meta: modernMeta })
    for (const headers of [{ 'mcp-method': 'tools/list' }, { 'mcp-protocol-version': '2025-11-25', 'mcp-method': 'tools/list' }, { 'mcp-protocol-version': '2026-07-28' }, { 'mcp-protocol-version': '2026-07-28', 'mcp-method': 'tools/call' }]) {
      const r = await handleMcpMessage(server(), list, headers, ctx())
      expect([r.status, body(r).error!.code]).toEqual([400, RPC.headerMismatch])
    }
  })
  it('an unknown version is 400 UnsupportedProtocolVersion listing ours', async () => {
    const meta = { ...modernMeta, 'io.modelcontextprotocol/protocolVersion': '2099-01-01' }
    const r = await handleMcpMessage(server(), rpc('tools/list', { _meta: meta }), { 'mcp-protocol-version': '2099-01-01', 'mcp-method': 'tools/list' }, ctx())
    expect(r.status).toBe(400)
    expect(body(r).error).toEqual({ code: -32022, message: 'Unsupported protocol version', data: { supported: SUPPORTED_VERSIONS, requested: '2099-01-01' } })
  })
  it('ping went in 2026-07-28: 404 for modern clients, answered for legacy ones', async () => {
    const r = await handleMcpMessage(server(), rpc('ping', { _meta: modernMeta }), modernHeaders('ping'), ctx())
    expect([r.status, body(r).error!.code]).toEqual([404, RPC.methodNotFound])
    expect(body(await handleMcpMessage(server(), rpc('ping'), {}, ctx())).result).toEqual({})
  })
  it('a 2026-07-28 header without _meta is a header mismatch', async () => {
    const r = await handleMcpMessage(server(), rpc('tools/list'), modernHeaders('tools/list'), ctx())
    expect([r.status, body(r).error!.code]).toEqual([400, RPC.headerMismatch])
  })
  it('an older version in _meta is told only the modern ones go there', async () => {
    const meta = { ...modernMeta, 'io.modelcontextprotocol/protocolVersion': '2025-11-25' }
    const r = await handleMcpMessage(server(), rpc('tools/list', { _meta: meta }), { 'mcp-protocol-version': '2025-11-25', 'mcp-method': 'tools/list' }, ctx())
    expect([r.status, body(r).error!.data]).toEqual([400, { supported: MODERN_VERSIONS, requested: '2025-11-25' }])
  })
  it('an unknown method is 404 with Method not found', async () => {
    const r = await handleMcpMessage(server(), rpc('resources/list', { _meta: modernMeta }), modernHeaders('resources/list'), ctx())
    expect([r.status, body(r).error!.code]).toEqual([404, RPC.methodNotFound])
  })
})

describe('messages and tool errors', () => {
  it('not JSON, a batch from a client after 2025-03-26, or not JSON-RPC 2.0 is 400', async () => {
    expect(body(await handleMcpMessage(server(), undefined, {}, ctx())).error!.code).toBe(RPC.parse)
    expect(body(await handleMcpMessage(server(), [rpc('tools/list')], { 'mcp-protocol-version': '2025-06-18' }, ctx())).error!.code).toBe(RPC.invalidRequest)
    expect(body(await handleMcpMessage(server(), [], {}, ctx())).error!.code).toBe(RPC.invalidRequest)
    expect((await handleMcpMessage(server(), { id: 1, method: 'tools/list' }, {}, ctx())).status).toBe(400)
  })
  it('a 2025-03-26 client (no version header) may batch: one answer per request, none for notices', async () => {
    const c = ctx()
    const r = await handleMcpMessage(server(), [rpc('tools/list', undefined, 1), { jsonrpc: '2.0', method: 'notifications/initialized' }, rpc('tools/call', { name: 'get_occasion', arguments: { slug: 'x' } }, 2)], {}, c)
    expect(r.status).toBe(200)
    expect((r.body as Array<{ id: number }>).map(a => a.id)).toEqual([1, 2])
    expect(c.calls).toEqual(['get_occasion'])
    expect(await handleMcpMessage(server(), [{ jsonrpc: '2.0', method: 'notifications/initialized' }], {}, ctx())).toEqual({ status: 202 })
  })
  it('an unknown tool is invalid params, and isn\'t counted', async () => {
    const c = ctx()
    const r = await handleMcpMessage(server(), rpc('tools/call', { name: 'delete_everything' }), {}, c)
    expect(body(r).error!.code).toBe(RPC.invalidParams)
    expect(c.calls).toEqual([])
  })
  it('a refusal (4xx) is a tool result the model reads, with the API\'s sentence and data', async () => {
    const refuse = server(async () => { throw Object.assign(new Error('x'), { statusCode: 409, statusMessage: 'That day is full.', data: { full: ['boat'] } }) })
    const r = await handleMcpMessage(refuse, rpc('tools/call', { name: 'hold_and_get_payment_link', arguments: {} }), {}, ctx())
    expect(r.status).toBe(200)
    expect(body(r).result).toEqual({ content: [{ type: 'text', text: 'That day is full. (409)' }], structuredContent: { error: { statusCode: 409, message: 'That day is full.', data: { full: ['boat'] } } }, isError: true })
  })
  it('a limit reached says when to try again', async () => {
    const limited = server(async () => { throw Object.assign(new Error('x'), { statusCode: 429, statusMessage: 'Too many quotes from this address. Wait a minute and try again.' }) })
    const r = await handleMcpMessage(limited, rpc('tools/call', { name: 'build_quote', arguments: {} }), {}, ctx())
    expect(body(r).result!.structuredContent).toEqual({ error: { statusCode: 429, message: 'Too many quotes from this address. Wait a minute and try again.', retryAfterSeconds: 60 } })
  })
  it('anything else is an apology that names nothing, and is reported once', async () => {
    const seen: string[] = []
    const broken = { ...server(async () => { throw new Error('connect ECONNREFUSED 10.0.0.1:5432') }), onError: (n: string) => seen.push(n) }
    const r = await handleMcpMessage(broken, rpc('tools/call', { name: 'list_occasions' }), {}, ctx())
    expect(body(r).result!.isError).toBe(true)
    expect(JSON.stringify(body(r))).not.toContain('ECONNREFUSED')
    expect(seen).toEqual(['list_occasions'])
  })
  it('the log line for a broken tool keeps only the error\'s first line, never what follows', () => {
    const e = new Error('insert into booking failed\nDETAIL: Key (phone)=(+233240000007) already exists')
    expect(mcpErrorLine('hold_and_get_payment_link', e)).toBe('[mcp] hold_and_get_payment_link failed: insert into booking failed')
  })
  it('the Base64 sentinel decodes, and plain values stay as sent', () => {
    expect(headerValue('=?base64?SGVsbG8sIOS4lueVjA==?=')).toBe('Hello, 世界')
    expect(headerValue('list_occasions')).toBe('list_occasions')
  })
})

describe('the tools', () => {
  it('are the ones #120 names, plus the occasions build_quote needs, in a fixed order', () => {
    expect(tools.map(t => t.name)).toEqual(['list_occasions', 'get_occasion', 'search_experiences', 'search_stays', 'get_experience', 'check_availability', 'build_quote', 'hold_and_get_payment_link', 'get_booking_status'])
  })
  it('each has an object schema with no $ref left, a title and a description; only the hold writes', () => {
    for (const t of tools) {
      expect(t.inputSchema.type).toBe('object')
      expect(JSON.stringify(t.inputSchema)).not.toContain('$ref')
      expect(t.title.length && t.description.length).toBeTruthy()
      expect(t.annotations.readOnlyHint).toBe(t.name !== 'hold_and_get_payment_link')
    }
  })
  it('build_quote takes v1\'s QuoteRequest, and the hold its BookingRequest plus the key', () => {
    const quote = tools.find(t => t.name === 'build_quote')!.inputSchema as { properties: Record<string, { type?: unknown }>, required: string[], additionalProperties: boolean }
    expect(Object.keys(quote.properties)).toEqual(['theme', 'date', 'guests', 'nights', 'stops'])
    expect([quote.required, quote.properties.guests!.type, quote.additionalProperties]).toEqual([['theme', 'date', 'guests'], 'integer', false])
    const hold = tools.find(t => t.name === 'hold_and_get_payment_link')!.inputSchema as { properties: Record<string, unknown>, required: string[] }
    expect(Object.keys(hold.properties)).toEqual(['theme', 'date', 'guests', 'nights', 'stops', 'contact', 'agent', 'times', 'expectedTotalPesewas', 'idempotencyKey'])
    expect(hold.required).toEqual(['theme', 'date', 'guests', 'contact', 'agent', 'idempotencyKey'])
  })
  it('both searches take near and within_minutes as v1 describes them (#1270)', () => {
    const paths = openApiSpec('', { name: '' }).paths
    for (const [name, path] of [['search_experiences', '/experiences'], ['search_stays', '/stays']] as const) {
      const args = (tools.find(t => t.name === name)!.inputSchema as { properties: Record<string, unknown> }).properties
      for (const arg of ['near', 'within_minutes']) {
        const p = paths[path].get.parameters.find(x => x.name === arg)!
        expect(args[arg], `${name}.${arg}`).toEqual({ ...p.schema, description: p.description })
      }
    }
  })
  it('every tool has a case in run.ts', () => {
    const run = readFileSync('layers/booking/server/mcp/run.ts', 'utf8')
    for (const t of tools) expect(run).toContain(`case '${t.name}':`)
  })
  it('search: every word, any order, in name, description, partner or kind; then partner; then the limit', () => {
    const e = (slug: string, name: string, partner: string, description = '', kind = 'experience') => ({ slug, name, kind, description, partner: { slug: partner, name: partner.replace('-', ' ') } })
    const all = [e('sunset-cruise', 'Sunset cruise', 'dodi-world', 'A boat on the lake'), e('breakfast', 'Breakfast', 'senchi-kitchen', '', 'meal'), e('gorge-walk', 'Akwamu gorge walk', 'gorge-guides')]
    expect(searchExperiences(all, { query: 'lake BOAT' }).map(x => x.slug)).toEqual(['sunset-cruise'])
    expect(searchExperiences(all, { query: 'meal' }).map(x => x.slug)).toEqual(['breakfast'])
    expect(searchExperiences(all, { query: 'dodi' }).map(x => x.slug)).toEqual(['sunset-cruise'])
    expect(searchExperiences(all, { partner: 'gorge-guides' }).map(x => x.slug)).toEqual(['gorge-walk'])
    expect(searchExperiences(all, { limit: 2 })).toHaveLength(2)
    expect(searchExperiences(all, {})).toHaveLength(3)
  })
})
