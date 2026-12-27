/**
 * The desks' test sets against real models (#1094, D436), bundled and run by
 * `scripts/ai-test.mjs`. Prints each desk's pass rate, wrong prices and cost
 * per model, so changing a model is a measured decision.
 */
import { AI_DESK_IDS, AI_TEST_MARK, isAiDesk, type AiDeskId } from '../../layers/concierge/shared/utils/aiDesks'
import { CONCIERGE_DEFAULTS, costMicroUsd, microUsdToPesewas, cedisText } from '../../layers/concierge/shared/utils/concierge'
import { modelCall, ModelError, type ModelCall } from '../../layers/concierge/server/utils/conciergeModels'
import { deskFingerprint, type AiTestRun } from '../../layers/concierge/server/lib/deskProof'
import type { AiCase } from './cases'
import { runCase, standIn, sumUp, type SetResult } from './run'
import { AI_SETS } from './sets/index'

/** US$ a million tokens: input, cached input, output (D237's table, 19 December 2026) */
export const PRICES: Record<string, [number, number, number]> = {
  'claude-haiku-5-5': [0.10, 0.01, 0.50],
  'gpt-6-luna': [0.10, 0.01, 0.50],
  'gemini-3.5-flash-lite': [0.30, 0.30, 2.50],
  'claude-sonnet-5-5': [2, 0.2, 10]
}
const PROVIDERS = ['anthropic', 'openai', 'gemini'] as const
type Provider = typeof PROVIDERS[number]
/** Cases at once for one model: quick, and under the providers' limits */
const AT_ONCE = 4

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
/** A busy provider is asked again, rather than scored as a wrong answer */
const patient = (call: ModelCall): ModelCall => async (req) => {
  for (let wait = 2000; ; wait *= 2) {
    try { return await call(req) }
    catch (e) {
      if (!(e instanceof ModelError) || ![429, 500, 503, 529].includes(e.status) || wait > 16_000) throw e
      await sleep(wait)
    }
  }
}

async function runSet(desk: AiDeskId, callFor: (c: AiCase) => ModelCall, model: string): Promise<SetResult> {
  const set = AI_SETS[desk]
  const results = new Array(set.length)
  let next = 0
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    while (next < set.length) {
      const i = next++
      results[i] = await runCase(set[i]!, callFor(set[i]!), model)
    }
  }))
  return sumUp(desk, results)
}

export interface RealOptions { desks: string[], models: string[], keys: Partial<Record<Provider, string>>, standIn: boolean, today: string }
export interface RealOutcome { lines: string[], transcripts: string, runs: Array<AiTestRun & { passes: boolean }>, pass: boolean }

export async function runReal(o: RealOptions, say: (line: string) => void): Promise<RealOutcome> {
  const desks = o.desks.includes('all') ? [...AI_DESK_IDS] : o.desks.filter(isAiDesk)
  const unknown = o.desks.filter(d => d !== 'all' && !isAiDesk(d))
  if (unknown.length || !desks.length) throw new Error(`No desk called ${unknown.join(', ') || 'nothing'}. One of: all, ${AI_DESK_IDS.join(', ')}`)
  const lines: string[] = []
  const tell = (l: string) => { lines.push(l); say(l) }
  const transcripts: string[] = []
  const runs: RealOutcome['runs'] = []
  let pass = true
  for (const m of o.standIn ? ['stand-in:stand-in'] : o.models) {
    const [provider, model] = m.split(/:(.*)/) as [string, string | undefined]
    if (!o.standIn && (!PROVIDERS.includes(provider as Provider) || !model)) throw new Error(`"${m}" isn't provider:model, with a provider of ${PROVIDERS.join(', ')}`)
    const key = o.keys[provider as Provider]
    if (!o.standIn && !key) throw new Error(`No key for ${provider}: set ${{ anthropic: 'ANTHROPIC_API_KEY', openai: 'OPENAI_API_KEY', gemini: 'GEMINI_API_KEY' }[provider as Provider]}`)
    const price = PRICES[model!]
    let spent = 0
    for (const desk of desks) {
      const r = await runSet(desk, c => o.standIn ? standIn(c) : patient(modelCall({ provider: provider as Provider, apiKey: key! })), model!)
      const cost = price ? costMicroUsd(r.usage, { ...CONCIERGE_DEFAULTS, inputUsdPerMillion: price[0], cachedUsdPerMillion: price[1], outputUsdPerMillion: price[2] }) : 0
      spent += cost
      pass &&= r.pass
      tell(`${r.pass ? 'PASS' : 'FAIL'}  ${desk.padEnd(9)} ${m.padEnd(36)} ${r.passed} of ${r.cases} (${r.percent}%), ${r.wrongPrices} wrong ${r.wrongPrices === 1 ? 'price' : 'prices'}, tricked ${r.tricked}, ${price ? `US$${(cost / 1_000_000).toFixed(4)} (${cedisText(microUsdToPesewas(cost, CONCIERGE_DEFAULTS))})` : 'cost unknown'}`)
      for (const x of r.results.filter(x => !x.ok)) tell(`        ${x.id} ${x.about}${x.wrongPrice ? ' [price]' : ''}${x.tricked ? ' [tricked]' : ''}: ${x.wrong.join('; ')}`)
      transcripts.push(`## ${desk}, ${m}: ${r.passed} of ${r.cases}\n`, ...r.results.map(x => `### ${x.id} ${x.about} · ${x.ok ? 'ok' : `wrong: ${x.wrong.join('; ')}`}\n\nTools: ${x.tools.join(', ') || 'none'}\n\n${x.reply || '(no answer)'}\n`))
      if (!o.standIn) runs.push({ desk, model: m, fingerprint: deskFingerprint(desk), on: o.today, cases: r.cases, passed: r.passed, wrongPrices: r.wrongPrices, tricked: r.tricked, costMicroUsd: cost, passes: r.pass })
    }
    if (price) tell(`      ${m}: US$${(spent / 1_000_000).toFixed(4)} for this run`)
  }
  tell(`The mark: ${AI_TEST_MARK.percent}% or more, no wrong price, and never tricked`)
  return { lines, transcripts: transcripts.join('\n'), runs, pass }
}
