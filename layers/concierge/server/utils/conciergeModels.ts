/**
 * Talking to the model (#61, D237, D250): one adapter per provider (Anthropic,
 * OpenAI, Google), all over plain fetch, and the turn loop that lets the model
 * call tools until it answers. Imports nothing, so the blind model test
 * (`scripts/concierge-model-test.mjs`) runs the same code as the site.
 * Unit-tested with a stand-in model in tests/unit/concierge/models.test.ts.
 *
 * Never logs a prompt, a message or a key. Errors carry the provider's
 * status and a short reason only.
 */

/** The photos every provider here takes: what our own stores draw (WebP) and what a phone sends */
export const MODEL_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const
/** A photo as it goes to a model: `data` is base64 */
export interface ModelPhoto { type: typeof MODEL_PHOTO_TYPES[number], data: string }

export interface ToolCall { id: string, name: string, args: Record<string, unknown> }
export type ModelMessage =
  | { role: 'user', text: string, /** Photos, and the marks around each, before the words. Only the gateway puts them here (`deskCall.ts`, #1264) */ shown?: Array<string | ModelPhoto> }
  | { role: 'assistant', text: string, toolCalls: ToolCall[], /** The provider's own blocks from this answer, its thinking with them, sent back as they came */ kept?: unknown[] }
  | { role: 'tool', results: Array<{ id: string, name: string, content: string }> }

export interface ModelTool { name: string, description: string, parameters: Record<string, unknown> }

export interface ModelRequest {
  model: string
  system: string
  messages: ModelMessage[]
  tools: ModelTool[]
  maxOutputTokens: number
  /** Tokens it may think with, on top of those (`THINKING_ROOM`) */
  thinkingRoom?: number
  signal?: AbortSignal
}

export interface ModelAnswer {
  text: string
  toolCalls: ToolCall[]
  usage: { inputTokens: number, cachedTokens: number, outputTokens: number }
  /** It isn't a whole answer: it ran out of tokens part way, or the provider's safeguards stopped it (#1280) */
  stopped?: 'cut_off' | 'declined'
  /** What has to go back with its tools' answers, for a provider that asks for it */
  kept?: unknown[]
}

/**
 * Tokens a model may think with, on top of those it may write (#1280). The
 * providers count both against one limit, and today's models think unless told
 * not to: with room for the words alone, they can stop before the first one.
 * Only what is used is paid for.
 */
export const THINKING_ROOM = 4000

export type ModelCall = (req: ModelRequest) => Promise<ModelAnswer>

export interface ProviderOptions {
  provider: 'anthropic' | 'openai' | 'gemini'
  apiKey: string
  /** A stand-in for tests: honoured by the caller only on localhost outside production */
  baseUrl?: string
}

/** A provider's refusal or a broken answer: the status and a short reason, never the request */
export class ModelError extends Error {
  status: number
  constructor(status: number, reason: string) {
    super(`model ${status}: ${reason.slice(0, 160)}`)
    this.status = status
  }
}

async function postJson(url: string, headers: Record<string, string>, body: unknown, signal?: AbortSignal): Promise<Record<string, unknown>> {
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal })
  const text = await res.text()
  let json: Record<string, unknown>
  try {
    json = JSON.parse(text)
  }
  catch {
    throw new ModelError(res.status, 'not JSON')
  }
  if (!res.ok) {
    const err = json.error as { message?: string, type?: string } | string | undefined
    // A provider can quote what it couldn't read: a long run of a photo's data never reaches the log (#1264)
    throw new ModelError(res.status, (typeof err === 'string' ? err : err?.type ?? err?.message ?? 'refused').replace(/[\w+/=-]{40,}/g, '…'))
  }
  return json
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
const parseArgs = (s: unknown): Record<string, unknown> => {
  if (s && typeof s === 'object') return s as Record<string, unknown>
  try {
    const o = JSON.parse(String(s ?? '{}'))
    return o && typeof o === 'object' ? o : {}
  }
  catch {
    return {}
  }
}

/**
 * What a user's turn says, in one provider's own form (#1264). A turn with no
 * photo stays the plain words it was. A photo of a type the provider doesn't
 * take is refused here, by name: it is never left out and answered without.
 */
function turnParts<T>(m: Extract<ModelMessage, { role: 'user' }>, words: (text: string) => T, photo: (p: ModelPhoto) => T, takes: readonly string[] = MODEL_PHOTO_TYPES): T[] {
  return [...(m.shown ?? []).map((x) => {
    if (typeof x === 'string') return words(x)
    if (!takes.includes(x.type)) throw new ModelError(415, `it takes no photo of the type ${x.type}`)
    return photo(x)
  }), words(m.text)]
}

const stoppedBy = (why: unknown, short: string[], declined: string[]): Pick<ModelAnswer, 'stopped'> =>
  short.includes(String(why)) ? { stopped: 'cut_off' } : declined.includes(String(why)) ? { stopped: 'declined' } : {}

/* Anthropic's Messages API: the instructions and tools are marked for its cache, so a conversation pays for them once */
function anthropic(o: ProviderOptions): ModelCall {
  const base = (o.baseUrl ?? 'https://api.anthropic.com').replace(/\/$/, '')
  return async (req) => {
    const messages: unknown[] = []
    for (const m of req.messages) {
      if (m.role === 'user') messages.push({ role: 'user', content: m.shown ? turnParts<unknown>(m, text => ({ type: 'text', text }), p => ({ type: 'image', source: { type: 'base64', media_type: p.type, data: p.data } })) : m.text })
      else if (m.role === 'assistant') messages.push({ role: 'assistant', content: m.kept ?? [...(m.text ? [{ type: 'text', text: m.text }] : []), ...m.toolCalls.map(c => ({ type: 'tool_use', id: c.id, name: c.name, input: c.args }))] })
      else messages.push({ role: 'user', content: m.results.map(r => ({ type: 'tool_result', tool_use_id: r.id, content: r.content })) })
    }
    const tools = req.tools.map((t, i) => ({ name: t.name, description: t.description, input_schema: t.parameters, ...(i === req.tools.length - 1 ? { cache_control: { type: 'ephemeral' } } : {}) }))
    const json = await postJson(`${base}/v1/messages`, { 'x-api-key': o.apiKey, 'anthropic-version': '2023-06-01' }, {
      model: req.model,
      max_tokens: req.maxOutputTokens + (req.thinkingRoom ?? 0),
      system: [{ type: 'text', text: req.system, cache_control: { type: 'ephemeral' } }],
      // No tools (Ask Help, #666): leave the list out, as an empty one is refused
      ...(tools.length ? { tools } : {}),
      messages
    }, req.signal)
    const content = Array.isArray(json.content) ? json.content as Array<Record<string, unknown>> : []
    const usage = (json.usage ?? {}) as Record<string, unknown>
    const cached = num(usage.cache_read_input_tokens)
    const thought = content.some(c => c.type === 'thinking' || c.type === 'redacted_thinking')
    return {
      ...stoppedBy(json.stop_reason, ['max_tokens', 'model_context_window_exceeded'], ['refusal']),
      // Its thinking goes back unchanged with a tool's answer, as Anthropic asks
      ...(thought && content.some(c => c.type === 'tool_use') ? { kept: content } : {}),
      text: content.filter(c => c.type === 'text').map(c => String(c.text ?? '')).join('').trim(),
      toolCalls: content.filter(c => c.type === 'tool_use').map(c => ({ id: String(c.id), name: String(c.name), args: parseArgs(c.input) })),
      // Anthropic counts cached and newly cached input apart from input_tokens
      usage: { inputTokens: num(usage.input_tokens) + cached + num(usage.cache_creation_input_tokens), cachedTokens: cached, outputTokens: num(usage.output_tokens) }
    }
  }
}

/* OpenAI's Chat Completions API: it caches long, repeated beginnings by itself */
function openai(o: ProviderOptions): ModelCall {
  const base = (o.baseUrl ?? 'https://api.openai.com').replace(/\/$/, '')
  return async (req) => {
    const messages: unknown[] = [{ role: 'system', content: req.system }]
    for (const m of req.messages) {
      if (m.role === 'user') messages.push({ role: 'user', content: m.shown ? turnParts<unknown>(m, text => ({ type: 'text', text }), p => ({ type: 'image_url', image_url: { url: `data:${p.type};base64,${p.data}` } })) : m.text })
      else if (m.role === 'assistant') messages.push({ role: 'assistant', content: m.text || null, ...(m.toolCalls.length ? { tool_calls: m.toolCalls.map(c => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args) } })) } : {}) })
      else for (const r of m.results) messages.push({ role: 'tool', tool_call_id: r.id, content: r.content })
    }
    const json = await postJson(`${base}/v1/chat/completions`, { authorization: `Bearer ${o.apiKey}` }, {
      model: req.model,
      max_completion_tokens: req.maxOutputTokens + (req.thinkingRoom ?? 0),
      messages,
      ...(req.tools.length ? { tools: req.tools.map(t => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } })) } : {})
    }, req.signal)
    const choice = (Array.isArray(json.choices) ? json.choices[0] : null) as { message?: { content?: string | null, tool_calls?: Array<{ id: string, function: { name: string, arguments: string } }> }, finish_reason?: string } | null
    const usage = (json.usage ?? {}) as { prompt_tokens?: number, completion_tokens?: number, prompt_tokens_details?: { cached_tokens?: number } }
    return {
      ...stoppedBy(choice?.finish_reason, ['length'], ['content_filter']),
      text: String(choice?.message?.content ?? '').trim(),
      toolCalls: (choice?.message?.tool_calls ?? []).map(c => ({ id: c.id, name: c.function.name, args: parseArgs(c.function.arguments) })),
      usage: { inputTokens: num(usage.prompt_tokens), cachedTokens: num(usage.prompt_tokens_details?.cached_tokens), outputTokens: num(usage.completion_tokens) }
    }
  }
}

/** Gemini's function declarations take a smaller JSON Schema: no additionalProperties, anyOf only where needed */
function geminiSchema(s: unknown): unknown {
  if (Array.isArray(s)) return s.map(geminiSchema)
  if (!s || typeof s !== 'object') return s
  const o = s as Record<string, unknown>
  if (Array.isArray(o.anyOf)) return geminiSchema(o.anyOf.find(x => (x as { type?: string }).type === 'object') ?? o.anyOf[0])
  return Object.fromEntries(Object.entries(o).filter(([k]) => k !== 'additionalProperties').map(([k, v]) => [k, geminiSchema(v)]))
}

/* Google's Gemini API (generateContent) */
function gemini(o: ProviderOptions): ModelCall {
  const base = (o.baseUrl ?? 'https://generativelanguage.googleapis.com').replace(/\/$/, '')
  return async (req) => {
    const contents: unknown[] = []
    for (const m of req.messages) {
      if (m.role === 'user') contents.push({ role: 'user', parts: turnParts<unknown>(m, text => ({ text }), p => ({ inlineData: { mimeType: p.type, data: p.data } })) })
      else if (m.role === 'assistant') contents.push({ role: 'model', parts: m.kept ?? [...(m.text ? [{ text: m.text }] : []), ...m.toolCalls.map(c => ({ functionCall: { name: c.name, args: c.args } }))] })
      else contents.push({ role: 'user', parts: m.results.map(r => ({ functionResponse: { name: r.name, response: { content: r.content } } })) })
    }
    const json = await postJson(`${base}/v1beta/models/${encodeURIComponent(req.model)}:generateContent`, { 'x-goog-api-key': o.apiKey }, {
      systemInstruction: { parts: [{ text: req.system }] },
      contents,
      ...(req.tools.length ? { tools: [{ functionDeclarations: req.tools.map(t => ({ name: t.name, description: t.description, parameters: geminiSchema(t.parameters) })) }] } : {}),
      generationConfig: { maxOutputTokens: req.maxOutputTokens + (req.thinkingRoom ?? 0) }
    }, req.signal)
    const cand = (Array.isArray(json.candidates) ? json.candidates[0] : null) as { content?: { parts?: Array<{ text?: string, thoughtSignature?: string, functionCall?: { name: string, args?: Record<string, unknown> } }> }, finishReason?: string } | null
    const parts = cand?.content?.parts ?? []
    const usage = (json.usageMetadata ?? {}) as { promptTokenCount?: number, candidatesTokenCount?: number, thoughtsTokenCount?: number, cachedContentTokenCount?: number }
    return {
      // Any end but STOP is an answer that isn't whole: its safeguards, a broken tool call, a loop
      ...(cand?.finishReason && cand.finishReason !== 'STOP' ? { stopped: cand.finishReason === 'MAX_TOKENS' ? 'cut_off' as const : 'declined' as const } : {}),
      // Its thinking's signature goes back in the part it came in, or Gemini 3 refuses the tool's answer
      ...(parts.some(p => p.functionCall && p.thoughtSignature) ? { kept: parts } : {}),
      text: parts.map(p => p.text ?? '').join('').trim(),
      // Gemini gives no call ids: the order is the id
      toolCalls: parts.filter(p => p.functionCall).map((p, i) => ({ id: `call_${i}`, name: p.functionCall!.name, args: parseArgs(p.functionCall!.args) })),
      usage: { inputTokens: num(usage.promptTokenCount), cachedTokens: num(usage.cachedContentTokenCount), outputTokens: num(usage.candidatesTokenCount) + num(usage.thoughtsTokenCount) }
    }
  }
}

/** The call for a provider */
export function modelCall(o: ProviderOptions): ModelCall {
  if (o.provider === 'anthropic') return anthropic(o)
  if (o.provider === 'openai') return openai(o)
  if (o.provider === 'gemini') return gemini(o)
  throw new Error('Unknown provider')
}

/** A turn that failed part way, with what its earlier calls used */
export class TurnError extends Error {
  usage: ModelAnswer['usage']
  calls: number
  constructor(cause: unknown, usage: ModelAnswer['usage'], calls: number) {
    super(String((cause as Error)?.message ?? cause).split('\n')[0])
    this.usage = usage
    this.calls = calls
  }
}

export interface TurnStep { tool: string, args: Record<string, unknown>, result: string }
export interface TurnResult {
  /** The model's answer; null when it ran out of calls without one, or what it gave isn't whole */
  reply: string | null
  /** Why what it gave isn't whole: half an answer is never shown as one, nor half a tool call run */
  stopped?: ModelAnswer['stopped']
  steps: TurnStep[]
  /** The conversation with this turn's calls and answer added */
  messages: ModelMessage[]
  usage: ModelAnswer['usage']
  calls: number
}

/**
 * One guest message: the model answers, or calls tools (each run by `exec`,
 * which turns a refusal into words the model can read) and is asked again,
 * up to `maxCalls` times. The engine's answers go back to the model; nothing
 * the model writes is used as a fact anywhere but its reply (D237).
 */
export async function runTurn(opts: {
  call: ModelCall
  model: string
  system: string
  tools: ModelTool[]
  history: ModelMessage[]
  maxCalls: number
  maxOutputTokens: number
  thinkingRoom?: number
  exec: (name: string, args: Record<string, unknown>) => Promise<string>
  signal?: AbortSignal
}): Promise<TurnResult> {
  const messages = [...opts.history]
  const steps: TurnStep[] = []
  const usage = { inputTokens: 0, cachedTokens: 0, outputTokens: 0 }
  let calls = 0
  while (calls < opts.maxCalls) {
    calls++
    let a: ModelAnswer
    try {
      a = await opts.call({ model: opts.model, system: opts.system, messages, tools: opts.tools, maxOutputTokens: opts.maxOutputTokens, thinkingRoom: opts.thinkingRoom, signal: opts.signal })
    }
    catch (e) {
      // The calls before this one were billed: the caller counts them even though the turn failed (D251)
      throw new TurnError(e, { ...usage }, calls - 1)
    }
    usage.inputTokens += a.usage.inputTokens
    usage.cachedTokens += a.usage.cachedTokens
    usage.outputTokens += a.usage.outputTokens
    messages.push({ role: 'assistant', text: a.text, toolCalls: a.toolCalls, ...(a.kept ? { kept: a.kept } : {}) })
    if (a.stopped) return { reply: null, stopped: a.stopped, steps, messages, usage, calls }
    if (!a.toolCalls.length) return { reply: a.text || null, steps, messages, usage, calls }
    const results = []
    for (const c of a.toolCalls) {
      const content = await opts.exec(c.name, c.args)
      steps.push({ tool: c.name, args: c.args, result: content })
      results.push({ id: c.id, name: c.name, content })
    }
    messages.push({ role: 'tool', results })
  }
  return { reply: null, steps, messages, usage, calls }
}
