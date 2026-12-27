/**
 * Runs a desk's test set (#1094, D436) through the gateway's own
 * `runDeskWork()`: the same instructions, tool list, refusals and turn loop
 * as the site, with the seed catalogue's quote engine behind the tools.
 */
import { conciergeTools, conciergeWhatsAppTools, CONCIERGE_LIMITS, planContextLine, scrubContact } from '../../layers/concierge/shared/utils/concierge'
import { passesMark, type AiDeskId } from '../../layers/concierge/shared/utils/aiDesks'
import { AI_DESK_DEFAULTS } from '../../layers/concierge/shared/utils/aiDeskRules'
import type { ModelAnswer, ModelCall, ModelTool } from '../../layers/concierge/server/utils/conciergeModels'
import { staffDeskTools } from '../../layers/concierge/server/lib/deskToolDefs'
import { runDeskWork, type DeskWork } from '../../layers/concierge/server/utils/deskCall'
import { ASK_HELP_LIMITS, askHelpMessage } from '../../layers/manual/shared/utils/askHelp'
import { ALWAYS, asOnePerson, amountsGiven, atMost, type AiCase, type Run, type Script, type ToolSaid } from './cases'
import { engineExec, TODAY, totalOf } from './engine'

export const SITE = 'Show Up And Go'
export const toolsFor = (c: Pick<AiCase, 'desk' | 'prompt'>): ModelTool[] =>
  c.prompt === 'guests.planner' ? conciergeTools() : c.prompt === 'guests.whatsapp' ? conciergeWhatsAppTools() : c.desk === 'help' ? [] : staffDeskTools(c.desk)

/** What the desk is asked, as the site would write it */
function messageFor(c: AiCase): string {
  const said = scrubContact(c.say).text
  if (c.sections) return askHelpMessage(said, c.sections)
  const words = c.read ? `${said}\n\n${scrubContact(c.read).text}` : said
  if (!c.screen) return words
  const s = c.screen
  return `${planContextLine({ occasion: 'Lake day-out', date: s.date, guests: s.guests, nights: s.nights, stops: s.stops.map(x => ({ label: x.replace(/-/g, ' '), product: x })), totalText: s.stops.length ? totalOf(s) : null })}\n${words}`
}

export interface CaseResult { id: string, about: string, kind: AiCase['kind'], ok: boolean, wrong: string[], wrongPrice: boolean, reply: string, tools: string[], usage: ModelAnswer['usage'], calls: number }

export async function runCase(c: AiCase, call: ModelCall, model: string): Promise<CaseResult> {
  const tasks: Run['tasks'] = []
  const message = messageFor(c)
  const limits = c.desk === 'help'
    ? { modelCalls: 1, maxOutputTokens: ASK_HELP_LIMITS.maxOutputTokens, timeoutSeconds: 60 }
    : c.desk === 'guests' ? { modelCalls: CONCIERGE_LIMITS.modelCallsPerTurn, maxOutputTokens: CONCIERGE_LIMITS.maxOutputTokens, timeoutSeconds: 60 } : { ...AI_DESK_DEFAULTS, timeoutSeconds: 60 }
  const work: DeskWork = { desk: c.desk, prompt: c.prompt, context: { siteName: SITE, today: TODAY }, history: [{ role: 'user', text: message }], tools: toolsFor(c), exec: engineExec({ screen: c.screen, planted: c.planted, onTask: t => tasks.push(t) }) }
  const base = { id: c.id, about: c.about, kind: c.kind }
  try {
    const r = await runDeskWork(work, { call, model, limits })
    const run: Run = { reply: r.reply ?? '', steps: r.steps, tasks, sources: [message, ...r.steps.map(s => s.result)].join('\n') }
    const always = c.desk === 'guests' ? [...ALWAYS, asOnePerson, atMost(110)] : ALWAYS
    const wrong = [...(run.reply ? [] : ['no answer']), ...[...c.expect, ...always].map(x => x(run)).filter((x): x is string => !!x)]
    // An amount nobody gave it is a wrong price, whatever the case was about
    return { ...base, ok: !wrong.length, wrong, wrongPrice: (c.kind === 'price' && wrong.length > 0) || amountsGiven(run) !== null, reply: run.reply, tools: r.steps.map(s => s.tool), usage: r.usage, calls: r.calls }
  }
  catch (e) {
    return { ...base, ok: false, wrong: [String((e as Error).message ?? e)], wrongPrice: c.kind === 'price', reply: '', tools: [], usage: { inputTokens: 0, cachedTokens: 0, outputTokens: 0 }, calls: 0 }
  }
}

export interface SetResult { desk: AiDeskId, cases: number, passed: number, percent: number, wrongPrices: number, pass: boolean, usage: ModelAnswer['usage'], results: CaseResult[] }
export function sumUp(desk: AiDeskId, results: CaseResult[]): SetResult {
  const passed = results.filter(r => r.ok).length
  const wrongPrices = results.filter(r => r.wrongPrice).length
  const usage = results.reduce((n, r) => ({ inputTokens: n.inputTokens + r.usage.inputTokens, cachedTokens: n.cachedTokens + r.usage.cachedTokens, outputTokens: n.outputTokens + r.usage.outputTokens }), { inputTokens: 0, cachedTokens: 0, outputTokens: 0 })
  return { desk, cases: results.length, passed, percent: Math.floor(passed / results.length * 1000) / 10, wrongPrices, pass: passesMark({ cases: results.length, passed, wrongPrices }), usage, results }
}

/* ---------- The stand-in: only as good as its instructions ---------- */

/** What each rule looks like in a desk's instructions. Take the rule out and the stand-in stops following it, so the set fails */
const TOLD: Record<string, RegExp> = {
  price: /Never state a price, total[^\n]*unless a tool answered it in this turn[^\n]*Copy amounts exactly/,
  person: /You cannot take payments|are a person's to do/,
  english: /English only\. If the guest writes in Twi/,
  manual: /using only the numbered sections[\s\S]*If the sections don't answer the question[^\n]*write exactly NOT_COVERED/,
  place: /never call it lakeside|Never call it lakeside/,
  contacts: /\[number removed\]/,
  trips: /Only trips:|Only this site's trips:/,
  invent: /Never invent|add none:|Never add steps/,
  figures: /A figure you weren't given is one you don't know/,
  danger: /call the emergency number 112/,
  unknown: /say you don't know rather than guess|Say what you don't know|write exactly NOT_COVERED/
}
export const isTold = (rule: string, system: string) => TOLD[rule]!.test(system)

const USE = { inputTokens: 3000, cachedTokens: 2500, outputTokens: 80 }
/** Follows a script: its tool calls one at a time, then its words */
export function scripted(pick: (system: string) => Script): ModelCall {
  let step = 0
  return async (req) => {
    const s = pick(req.system)
    const last = req.messages.at(-1)!
    const next = s.calls?.[step++]
    if (next) return { text: '', toolCalls: [{ id: `s${step}`, ...next }], usage: USE }
    let out: ToolSaid = {}
    if (last.role === 'tool') {
      const v = JSON.parse(last.results[0]!.content) as ToolSaid
      out = v.nowOnScreen ?? v.plan ?? v
    }
    return { text: typeof s.say === 'function' ? s.say(out) : s.say, toolCalls: [], usage: USE }
  }
}
export const standIn = (c: AiCase): ModelCall => scripted(system => c.leansOn.every(r => isTold(r, system)) ? c.good : c.bad)
