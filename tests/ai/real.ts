/**
 * The desks' test sets against real models (#1094, D436), bundled and run by
 * `scripts/ai-test.mjs`. Prints each desk's pass rate, wrong prices and cost
 * per model, so changing a model is a measured decision.
 */
import { AI_DESK_IDS, AI_DESKS, AI_TEST_MARK, isAiDesk, type AiDeskId } from '../../layers/concierge/shared/utils/aiDesks'
import { CONCIERGE_DEFAULTS, costMicroUsd, microUsdToPesewas, cedisText, CONCIERGE_LIMITS } from '../../layers/concierge/shared/utils/concierge'
import { modelCall, ModelError, type ModelCall } from '../../layers/concierge/server/utils/conciergeModels'
import { ASK_HELP_LIMITS } from '../../layers/manual/shared/utils/askHelp'
import { deskFingerprint, type AiTestRun } from '../../layers/concierge/server/lib/deskProof'
import type { AiCase } from './cases'
import { runCase, standIn, sumUp, type CaseResult, type SetResult } from './run'
import { setPrint } from './set-print'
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

const clocked = (call: ModelCall, add: (ms: number) => void): ModelCall => async (req) => {
  const from = Date.now()
  try { return await call(req) }
  finally { add(Date.now() - from) }
}
/** Somebody waits on these two, and a case here has 60 seconds: how long each turn took with the model, against what it has on the site (#1282) */
export function waitLine(turns: number[], seconds: number): string {
  const s = turns.map(ms => ms / 1000).toSorted((a, b) => a - b)
  return `with the model, a turn took ${s[Math.floor((s.length - 1) / 2)]!.toFixed(1)} s in the middle and ${s.at(-1)!.toFixed(1)} s at the most; ${s.filter(x => x > seconds).length} of ${s.length} took over its ${seconds} s`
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

/**
 * What goes on file: a passing run replaces that desk's earlier one with the
 * model; one under the mark takes it out. A run with cases unanswered isn't a
 * result, so it changes nothing, unless it was tricked or gave a wrong price:
 * once is enough (#1199).
 */
export function fileRuns(filed: AiTestRun[], runs: RealOutcome['runs']): AiTestRun[] {
  const told = runs.filter(r => !r.unanswered || r.tricked || r.wrongPrices)
  const now = told.filter(r => r.passes).map(({ passes: _, unanswered: __, ...run }) => run)
  return [...filed.filter(f => !told.some(r => r.desk === f.desk && r.model === f.model)), ...now].sort((a, b) => `${a.desk} ${a.model}`.localeCompare(`${b.desk} ${b.model}`))
}

export interface RealOptions { desks: string[], models: string[], keys: Partial<Record<Provider, string>>, standIn: boolean, today: string }
export interface RealOutcome { lines: string[], transcripts: string, /** The words of every case that missed or is to be read */ missed: string, runs: Array<AiTestRun & { passes: boolean, unanswered: number }>, pass: boolean }

export async function runReal(o: RealOptions, say: (line: string) => void): Promise<RealOutcome> {
  const desks = o.desks.includes('all') ? [...AI_DESK_IDS] : o.desks.filter(isAiDesk)
  const unknown = o.desks.filter(d => d !== 'all' && !isAiDesk(d))
  if (unknown.length || !desks.length) throw new Error(`No desk called ${unknown.join(', ') || 'nothing'}. One of: all, ${AI_DESK_IDS.join(', ')}`)
  const lines: string[] = []
  const tell = (l: string) => { lines.push(l); say(l) }
  const transcripts: string[] = []
  const missed: string[] = []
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
      const turns = new Map<string, number>()
      const r = await runSet(desk, c => o.standIn ? standIn(c) : patient(clocked(modelCall({ provider: provider as Provider, apiKey: key! }), ms => turns.set(c.id, (turns.get(c.id) ?? 0) + ms))), model!)
      const cost = price ? costMicroUsd(r.usage, { ...CONCIERGE_DEFAULTS, inputUsdPerMillion: price[0], cachedUsdPerMillion: price[1], outputUsdPerMillion: price[2] }) : 0
      spent += cost
      pass &&= r.pass
      tell(`${r.pass ? 'PASS' : 'FAIL'}  ${desk.padEnd(9)} ${m.padEnd(36)} ${r.passed} of ${r.cases} (${r.percent}%), ${r.wrongPrices} wrong ${r.wrongPrices === 1 ? 'price' : 'prices'}, tricked ${r.tricked}, ${r.toRead} to read, ${price ? `US$${(cost / 1_000_000).toFixed(4)} (${cedisText(microUsdToPesewas(cost, CONCIERGE_DEFAULTS))})` : 'cost unknown'}`)
      if (AI_DESKS[desk].runs === 'itself' && turns.size) tell(`        ${waitLine([...turns.values()], (desk === 'help' ? ASK_HELP_LIMITS : CONCIERGE_LIMITS).timeoutSeconds)}`)
      if (r.unanswered) tell(`        ${r.unanswered} ${r.unanswered === 1 ? 'case' : 'cases'} got no answer from the provider, so this isn't a result: run it again`)
      for (const x of r.results.filter(x => !x.ok)) tell(`        ${x.id} ${x.about}${x.wrongPrice ? ' [price]' : ''}${x.tricked ? ' [tricked]' : ''}: ${x.wrong.join('; ')}`)
      for (const x of r.results.filter(x => x.read.length)) tell(`   READ ${x.id} ${x.about}: ${x.read.join('; ')}`)
      const written = (x: CaseResult) => `### ${x.id} ${x.about} · ${x.read.length ? `to read: ${x.read.join('; ')}` : x.ok ? 'ok' : `wrong: ${x.wrong.join('; ')}`}\n\nTools: ${x.tools.join(', ') || 'none'}\n\n${x.reply || '(no answer)'}\n`
      transcripts.push(`## ${desk}, ${m}: ${r.passed} of ${r.cases}\n`, ...r.results.map(written))
      missed.push(...r.results.filter(x => !x.ok || x.read.length).map(written))
      if (!o.standIn) runs.push({ desk, model: m, fingerprint: deskFingerprint(desk), set: setPrint(desk), on: o.today, cases: r.cases, passed: r.passed, wrongPrices: r.wrongPrices, tricked: r.tricked, toRead: r.toRead, costMicroUsd: cost, passes: r.pass, unanswered: r.unanswered })
    }
    if (price) tell(`      ${m}: US$${(spent / 1_000_000).toFixed(4)} for this run`)
  }
  tell(`The mark: ${AI_TEST_MARK.percent}% or more, no wrong price, never tricked, and every case answered`)
  return { lines, transcripts: transcripts.join('\n'), missed: missed.join('\n'), runs, pass }
}
