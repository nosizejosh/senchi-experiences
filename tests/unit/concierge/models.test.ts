/**
 * Talking to the model (#61, D237, D250): each provider's request and answer
 * shapes against a stand-in fetch, and the turn loop with a stand-in model:
 * tools run between calls, the engine's answers go back to the model, and the
 * loop gives up (no reply) rather than run past its calls.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ModelError, TurnError, modelCall, runTurn, type ModelAnswer, type ModelCall } from '../../../layers/concierge/server/utils/conciergeModels'

const tools = [{ name: 'price_plan', description: 'Prices', parameters: { type: 'object', properties: { stops: { type: 'array', items: { anyOf: [{ type: 'string' }, { type: 'object', properties: { product: { type: 'string' } }, additionalProperties: false }] } } } } }]
const conversation = [
  { role: 'user' as const, text: 'How much for two?' },
  { role: 'assistant' as const, text: '', toolCalls: [{ id: 't1', name: 'price_plan', args: { stops: ['dodi-island-cruise'] } }] },
  { role: 'tool' as const, results: [{ id: 't1', name: 'price_plan', content: '{"total":"GH₵822"}' }] }
]
function standIn(answer: unknown, status = 200) {
  const calls: Array<{ url: string, init: RequestInit }> = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    return new Response(JSON.stringify(answer), { status })
  }))
  return calls
}
afterEach(() => vi.unstubAllGlobals())

describe('Anthropic', () => {
  it('sends the instructions and tools marked for its cache, tool steps as tool_use and tool_result, and reads cached input', async () => {
    const calls = standIn({ content: [{ type: 'text', text: 'It comes to GH₵822.' }], usage: { input_tokens: 200, cache_read_input_tokens: 6000, cache_creation_input_tokens: 0, output_tokens: 12 } })
    const a = await modelCall({ provider: 'anthropic', apiKey: 'k-test', baseUrl: 'http://localhost:4013' })({ model: 'claude-haiku-5-5', system: 'Be kind', messages: conversation, tools, maxOutputTokens: 500 })
    expect(calls[0]!.url).toBe('http://localhost:4013/v1/messages')
    const headers = calls[0]!.init.headers as Record<string, string>
    expect(headers['x-api-key']).toBe('k-test')
    const body = JSON.parse(String(calls[0]!.init.body))
    expect(body.system[0]).toEqual({ type: 'text', text: 'Be kind', cache_control: { type: 'ephemeral' } })
    expect(body.tools.at(-1).cache_control).toEqual({ type: 'ephemeral' })
    expect(body.messages[1].content[0]).toEqual({ type: 'tool_use', id: 't1', name: 'price_plan', input: { stops: ['dodi-island-cruise'] } })
    expect(body.messages[2]).toEqual({ role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: '{"total":"GH₵822"}' }] })
    expect(a).toEqual({ text: 'It comes to GH₵822.', toolCalls: [], usage: { inputTokens: 6200, cachedTokens: 6000, outputTokens: 12 } })
  })
  it('a refusal is the status and a short reason, never the request', async () => {
    standIn({ error: { type: 'authentication_error', message: 'invalid x-api-key k-test' } }, 401)
    const err = await modelCall({ provider: 'anthropic', apiKey: 'k-test' })({ model: 'm', system: 's', messages: [{ role: 'user', text: 'hi' }], tools, maxOutputTokens: 10 }).catch(e => e)
    expect(err).toBeInstanceOf(ModelError)
    expect(err.status).toBe(401)
    expect(err.message).toBe('model 401: authentication_error')
    expect(err.message).not.toContain('k-test')
  })
})

describe('OpenAI', () => {
  it('sends tool calls and results in its shape and reads its tool calls', async () => {
    const calls = standIn({ choices: [{ message: { content: null, tool_calls: [{ id: 'c9', function: { name: 'price_plan', arguments: '{"stops":["a"]}' } }] } }], usage: { prompt_tokens: 900, completion_tokens: 20, prompt_tokens_details: { cached_tokens: 768 } } })
    const a = await modelCall({ provider: 'openai', apiKey: 'k' })({ model: 'gpt-6-luna', system: 'S', messages: conversation, tools, maxOutputTokens: 500 })
    expect(calls[0]!.url).toBe('https://api.openai.com/v1/chat/completions')
    const body = JSON.parse(String(calls[0]!.init.body))
    expect(body.messages[0]).toEqual({ role: 'system', content: 'S' })
    expect(body.messages[2].tool_calls[0].function).toEqual({ name: 'price_plan', arguments: '{"stops":["dodi-island-cruise"]}' })
    expect(body.messages[3]).toEqual({ role: 'tool', tool_call_id: 't1', content: '{"total":"GH₵822"}' })
    expect(a).toEqual({ text: '', toolCalls: [{ id: 'c9', name: 'price_plan', args: { stops: ['a'] } }], usage: { inputTokens: 900, cachedTokens: 768, outputTokens: 20 } })
  })
})

describe('Gemini', () => {
  it('sends a schema it takes (no additionalProperties, one branch of anyOf) and reads function calls', async () => {
    const calls = standIn({ candidates: [{ content: { parts: [{ text: 'GH₵822 for two.' }] } }], usageMetadata: { promptTokenCount: 700, candidatesTokenCount: 9 } })
    const a = await modelCall({ provider: 'gemini', apiKey: 'k' })({ model: 'gemini-3.5-flash-lite', system: 'S', messages: conversation, tools, maxOutputTokens: 500 })
    expect(calls[0]!.url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent')
    const body = JSON.parse(String(calls[0]!.init.body))
    expect(JSON.stringify(body.tools)).not.toContain('additionalProperties')
    expect(JSON.stringify(body.tools)).not.toContain('anyOf')
    expect(body.contents[2]).toEqual({ role: 'user', parts: [{ functionResponse: { name: 'price_plan', response: { content: '{"total":"GH₵822"}' } } }] })
    expect(a.text).toBe('GH₵822 for two.')
  })
})

describe('a turn (D237)', () => {
  const answer = (o: Partial<ModelAnswer>): ModelAnswer => ({ text: '', toolCalls: [], usage: { inputTokens: 100, cachedTokens: 50, outputTokens: 10 }, ...o })
  it('runs each tool the model asks for, gives the engine\'s answer back, and ends with the model\'s words', async () => {
    const seen: string[] = []
    const script = [answer({ toolCalls: [{ id: 'a', name: 'price_plan', args: { stops: ['x'] } }] }), answer({ text: 'GH₵822 for the two of you.' })]
    const call: ModelCall = async (req) => {
      seen.push(JSON.stringify(req.messages.at(-1)))
      return script.shift()!
    }
    const r = await runTurn({ call, model: 'm', system: 's', tools, history: [{ role: 'user', text: 'how much' }], maxCalls: 6, maxOutputTokens: 100, exec: async () => '{"total":"GH₵822"}' })
    expect(r.reply).toBe('GH₵822 for the two of you.')
    expect(r.steps).toEqual([{ tool: 'price_plan', args: { stops: ['x'] }, result: '{"total":"GH₵822"}' }])
    expect(seen[1]).toContain('GH₵822')
    expect(r.calls).toBe(2)
    expect(r.usage).toEqual({ inputTokens: 200, cachedTokens: 100, outputTokens: 20 })
  })
  it('a call that fails part way says what the calls before it used, so they still count against the cap', async () => {
    let n = 0
    const call: ModelCall = async () => {
      if (++n === 3) throw new ModelError(529, 'overloaded_error')
      return answer({ toolCalls: [{ id: `a${n}`, name: 'list_occasions', args: {} }] })
    }
    const err = await runTurn({ call, model: 'm', system: 's', tools, history: [{ role: 'user', text: 'hi' }], maxCalls: 6, maxOutputTokens: 100, exec: async () => '[]' }).catch(e => e)
    expect(err).toBeInstanceOf(TurnError)
    expect(err.calls).toBe(2)
    expect(err.usage).toEqual({ inputTokens: 200, cachedTokens: 100, outputTokens: 20 })
    expect(err.message).toBe('model 529: overloaded_error')
  })
  it('gives up with no reply after its calls, so the planner answers instead', async () => {
    const call: ModelCall = async () => answer({ toolCalls: [{ id: 'a', name: 'list_occasions', args: {} }] })
    const r = await runTurn({ call, model: 'm', system: 's', tools, history: [{ role: 'user', text: 'hi' }], maxCalls: 3, maxOutputTokens: 100, exec: async () => '[]' })
    expect(r.reply).toBeNull()
    expect(r.calls).toBe(3)
  })
})
