/**
 * One door to a model (#1093, D435): the site asks one only through
 * `askDesk()` (layers/concierge/server/utils/aiGateway.ts). This fails a call
 * made anywhere else: a provider's address or SDK, its key, or the model
 * module used without the gateway. Nitro auto-imports `server/utils`, so a
 * call needs no import: the names are looked for, called, renamed or passed on.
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

/** The files that may ask whether the model is set up: the settings pages, the switches and the gateway. A new one is added here, by a person who looked */
const MAY_ASK = [ENV, GATEWAY, 'layers/concierge/server/utils/conciergeService.ts', 'layers/concierge/server/lib/deskProof.ts', 'layers/concierge/server/api/admin/concierge/index.get.ts', 'layers/concierge/server/api/admin/ai-desks/index.get.ts', 'layers/concierge/server/api/concierge/status.get.ts', 'layers/manual/server/utils/askHelpEnv.ts']
/** `.key` of what conciergeEnv() gives, straight away, by its variable (typed or not), or taken out of either */
const KEY_READ = /conciergeEnv\([^)]*\)\s*(?:\??\.key\b|\[)|\{[^{}]*\bkey\b[^{}]*\}\s*=\s*conciergeEnv\(|\b(\w+)\s*(?::[^=;\n]+)?=\s*conciergeEnv\([^)]*\)[\s\S]*?(?:\b\1\s*(?:\??\.key\b|\[)|\{[^{}]*\bkey\b[^{}]*\}\s*=\s*\1\b)/

const RULES: Array<{ what: string, finds: RegExp, only: string[] }> = [
  { what: 'an AI provider\'s address', finds: /api\.anthropic\.com|api\.openai\.com|generativelanguage\.googleapis\.com|api\.mistral\.ai|openrouter\.ai|api\.groq\.com|api\.deepseek\.com|api\.x\.ai|bedrock-runtime|aiplatform\.googleapis|api\.cohere\.|api\.perplexity\.ai|api\.together\.|api\.fireworks\.ai|huggingface\.co|api\.replicate\.com/, only: [MODELS] },
  { what: 'a model\'s route', finds: /\/v1\/messages\b|\/chat\/completions\b|\/v1\/responses\b|:generateContent\b/, only: [MODELS] },
  { what: 'an AI SDK', finds: /from\s+['"](?:@anthropic-ai\/|openai['"/]|@google\/gen|@ai-sdk\/|ai['"]|langchain|@langchain\/|@mistralai\/|groq-sdk|cohere-ai|replicate['"])|import\(\s*['"](?:@anthropic-ai\/|openai|@google\/gen|@ai-sdk\/|ai['"]|langchain)/, only: [] },
  { what: 'the model\'s key', finds: /env(?:\.|\[['"])NUXT_CONCIERGE_API_KEY/, only: [ENV] },
  { what: '`conciergeEnv()`', finds: /\bconciergeEnv\b/, only: MAY_ASK },
  { what: 'the model\'s key, from `conciergeEnv()`', finds: KEY_READ, only: [ENV, GATEWAY] },
  { what: '`modelCall()`', finds: /\bmodelCall\b/, only: [MODELS, GATEWAY, ...BY_HAND] },
  { what: '`runTurn()`', finds: /\brunTurn\b/, only: [MODELS, DESK_CALL, ...BY_HAND] },
  { what: '`runDeskWork()`', finds: /\brunDeskWork\b/, only: [DESK_CALL, GATEWAY] }
]
/** Without its comments. Strings are stepped over whole, so '/api/**' opens none; `//` opens one only after a space or at a line's start, so a web address or a pattern doesn't */
const code = (s: string) => s.replace(/<!--[\s\S]*?-->/g, '').replace(/'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`|\/\*[\s\S]*?\*\/|(?<=^|\s)\/\/[^\n]*/gm, t => (/^\/[/*]/.test(t) ? '' : t))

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
    ['the key', 'const key = process.env.NUXT_CONCIERGE_API_KEY'],
    ['a renamed import', 'import { modelCall as ask, runTurn as go } from \'../../concierge/server/utils/conciergeModels\''],
    ['the call given another name', 'const call = modelCall'],
    ['the turn loop with a type', 'await runTurn<Answer>({ call })'],
    ['the key from the settings', 'fetch(url, { headers: { authorization: conciergeEnv().key } })'],
    ['the key by its variable', 'const env = conciergeEnv()\nawait fetch(url, { headers: { \'x-api-key\': env.key } })'],
    ['the key taken out', 'const { key, model } = conciergeEnv()'],
    ['the key by a typed variable', 'const env: Env = conciergeEnv()\nask(env?.key)'],
    ['the key taken out of the variable', 'const env = conciergeEnv()\nconst { key } = env'],
    ['the settings under another name', 'import { conciergeEnv as settings } from \'./conciergeEnv\''],
    ['a call after a pattern with slashes', 'const s = u.replace(/^https?:\\/\\//, \'\'); const a = await modelCall({})(s)'],
    ['a provider inside a template in a template', 'const u = `${x ? `https://api.openai.com/v1/${y}` : \'\'}`'],
    ['another provider', 'await fetch(\'https://api.cohere.com/v2/chat\')'],
    ['a call after a path with stars', 'const all = \'/api/**\'\nconst a = await modelCall({})(req)\n/* the end */']
  ])('catches %s', (_, line) => {
    expect(outsideTheDoor('layers/booking/server/utils/x.ts', line).length).toBeGreaterThan(0)
  })
  it('whether a key is set may be read: it isn\'t the key', () => {
    expect(outsideTheDoor('layers/concierge/server/api/admin/concierge/index.get.ts', 'const env = conciergeEnv()\nreturn { keySet: env.keySet, model: env.model }')).toEqual([])
    expect(outsideTheDoor('layers/concierge/server/api/admin/concierge/index.get.ts', 'const env: Env = conciergeEnv()\nask(env?.key)')).toHaveLength(1)
  })
  it('leaves askDesk() and words about it alone', () => {
    expect(outsideTheDoor('layers/booking/server/utils/x.ts', '// modelCall() is the gateway\'s\nawait askDesk({ desk: \'sales\' })')).toEqual([])
  })
})
