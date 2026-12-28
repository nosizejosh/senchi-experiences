/**
 * One door to a model (#1093, D435): the site asks one only through
 * `askDesk()` (layers/concierge/server/utils/aiGateway.ts). This fails a call
 * made anywhere else: a provider's address or SDK, its key, or the model
 * module used without the gateway. Nitro auto-imports `server/utils`, so a
 * call needs no import: names are looked for as well.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const MODELS = 'layers/concierge/server/utils/conciergeModels.ts'
const DESK_CALL = 'layers/concierge/server/utils/deskCall.ts'
const GATEWAY = 'layers/concierge/server/utils/aiGateway.ts'
const ENV = 'layers/concierge/server/utils/conciergeEnv.ts'
/** The model test is a tool run by hand, not the site; it takes the same turn loop (D252) */
const BY_HAND = ['scripts/concierge-model-test.mjs']

const RULES: Array<{ what: string, finds: RegExp, only: string[] }> = [
  { what: 'an AI provider\'s address', finds: /api\.anthropic\.com|api\.openai\.com|generativelanguage\.googleapis\.com|api\.mistral\.ai|openrouter\.ai|api\.groq\.com|api\.deepseek\.com|api\.x\.ai|bedrock-runtime|aiplatform\.googleapis/, only: [MODELS] },
  { what: 'a model\'s route', finds: /\/v1\/messages\b|\/chat\/completions\b|\/v1\/responses\b|:generateContent\b/, only: [MODELS] },
  { what: 'an AI SDK', finds: /from\s+['"](?:@anthropic-ai\/|openai['"/]|@google\/gen|@ai-sdk\/|ai['"]|langchain|@langchain\/|@mistralai\/|groq-sdk)|import\(\s*['"](?:@anthropic-ai\/|openai|@google\/gen|@ai-sdk\/|ai['"]|langchain)/, only: [] },
  { what: 'the model\'s key', finds: /env(?:\.|\[['"])NUXT_CONCIERGE_API_KEY/, only: [ENV] },
  { what: '`modelCall()`', finds: /\bmodelCall\s*\(/, only: [MODELS, GATEWAY, ...BY_HAND] },
  { what: '`runTurn()`', finds: /\brunTurn\s*\(/, only: [MODELS, DESK_CALL, ...BY_HAND] },
  { what: '`runDeskWork()`', finds: /\brunDeskWork\s*\(/, only: [DESK_CALL, GATEWAY] }
]
const code = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/<!--[\s\S]*?-->/g, '').replace(/(^|\s)\/\/[^\n]*/g, '$1')

/** Every rule a file breaks */
export function outsideTheDoor(file: string, text: string): string[] {
  const src = code(text)
  return RULES.filter(r => !r.only.includes(file) && r.finds.test(src)).map(r => `${file}: ${r.what} outside the gateway. Ask a model with askDesk() (docs/code/72-ai-gateway.md)`)
}

function files(dir: string): string[] {
  let names: string[]
  try { names = readdirSync(dir) }
  catch { return [] }
  return names.filter(n => n !== 'node_modules' && !n.startsWith('.')).flatMap((n) => {
    const p = `${dir}/${n}`
    return statSync(p).isDirectory() ? files(p) : /\.(ts|mts|js|mjs|vue)$/.test(n) ? [p] : []
  })
}

describe('every model call goes through the gateway (#1093)', () => {
  // The check scripts are stand-in models: they answer the provider's route, they don't call it
  const site = ['app', 'layers', 'server'].flatMap(files)
  const scripts = files('scripts').filter(f => !/createServer/.test(readFileSync(f, 'utf8')))
  it('finds the site to look through', () => {
    expect(site.length).toBeGreaterThan(500)
    for (const f of [MODELS, DESK_CALL, GATEWAY, ENV]) expect(site).toContain(f)
  })
  it('nothing else on the site calls a model', () => {
    expect([...site, ...scripts].flatMap(f => outsideTheDoor(f, readFileSync(f, 'utf8')))).toEqual([])
  })
  it('no AI SDK is installed', () => {
    const p = JSON.parse(readFileSync(join('package.json'), 'utf8'))
    expect(Object.keys({ ...p.dependencies, ...p.devDependencies }).filter(d => /anthropic|openai|^ai$|@ai-sdk|google\/gen|langchain|mistral|groq/.test(d))).toEqual([])
  })
  it.each([
    ['a fetch to the provider', 'await fetch(\'https://api.anthropic.com/v1/messages\', {})'],
    ['the module\'s own call, auto-imported', 'const a = await modelCall({ provider: \'anthropic\', apiKey: k })(req)'],
    ['the turn loop', 'await runTurn({ call, model })'],
    ['the gateway\'s inside, without its switch and cap', 'await runDeskWork(work, { call })'],
    ['an SDK', 'import OpenAI from \'openai\''],
    ['the key', 'const key = process.env.NUXT_CONCIERGE_API_KEY']
  ])('catches %s', (_, line) => {
    expect(outsideTheDoor('layers/booking/server/utils/x.ts', line).length).toBeGreaterThan(0)
  })
  it('leaves askDesk() and words about it alone', () => {
    expect(outsideTheDoor('layers/booking/server/utils/x.ts', '// modelCall() is the gateway\'s\nawait askDesk({ desk: \'sales\' })')).toEqual([])
  })
})
