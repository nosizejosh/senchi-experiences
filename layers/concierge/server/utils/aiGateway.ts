import { and, eq, sql } from 'drizzle-orm'
import { aiDeskSpend } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { resendInstance } from '~~/server/utils/drivers'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { trace } from '../../../activity/server/utils/trace'
import { attentionRecipients } from '../../../booking/server/utils/attention'
import { brandSubject, siteBrand } from '../../../themes/shared/utils/siteBrand'
import { AI_DESKS, type AiDeskId, type AiRefusal } from '../../shared/utils/aiDesks'
import { AI_DESK_RULES, photoLimits, type AiDeskRules } from '../../shared/utils/aiDeskRules'
import { capState, cedisText, conciergeMonth, costMicroUsd, microUsdToPesewas, type ConciergeSettings } from '../../shared/utils/concierge'
import { DESK_PROMPTS } from '../prompts/index'
import { modelCall, TurnError, type TurnResult } from './conciergeModels'
import { conciergeEnv } from './conciergeEnv'
import { getConciergeSettings, monthSpend } from './conciergeSettings'
import { deskTested } from '../lib/deskProof'
import { noAnswerReason, staffState, type DeskState } from '../lib/deskState'
import { deskProblem, photoProblem, runDeskWork, type DeskLimits, type DeskProblem, type DeskWork } from './deskCall'
import { leaveTask } from './deskTasks'

/**
 * The one door to a model (#1093, D435; docs/code/72-ai-gateway.md): every
 * feature that asks one calls `askDesk()`, with the desk it is for. In order:
 * the desk's own instructions and only tools on its list, its switch and key,
 * room under its cap, and no photo beyond what its settings allow; then the model; then what it cost and one line in the
 * event log. What a desk can't do is left as a task for a person, except where
 * the feature has its own way on (the planner, Help's search). Never logs or
 * traces a word that was said. `tests/ai/one-door.test.ts` fails a model call
 * made anywhere else.
 */

export type { DeskState } from '../lib/deskState'

/**
 * The guests' desk and Help were built with their own switch, cap and
 * counters (D251, D269) and keep them: each says here whether it is on, and
 * counts its own calls. Help's is in the manual layer, which hands it over.
 */
const itself = new Map<AiDeskId, () => Promise<DeskState>>([['guests', guestsState]])
export function deskRunsItself(desk: AiDeskId, state: () => Promise<DeskState>) {
  itself.set(desk, state)
}
async function guestsState(): Promise<DeskState> {
  const env = conciergeEnv()
  const [{ settings }, month] = await Promise.all([getConciergeSettings(), monthSpend()])
  const spentPesewas = microUsdToPesewas(month.costMicroUsd, settings)
  const cap = capState(spentPesewas, settings)
  const why = !env.enabled ? 'switched_off' as const : !env.keySet ? 'no_key' as const : cap === 'over' ? 'over_cap' as const : null
  return { on: !why, why, spentPesewas, capPesewas: settings.capCedis * 100, near: cap !== 'ok' }
}

/** The model's prices, which System → Concierge holds for every desk (one provider, one model) */
const rates = async () => (await getConciergeSettings()).settings

export async function deskMonth(desk: AiDeskId, month = conciergeMonth(new Date())) {
  const [row] = await getAdminDB().select().from(aiDeskSpend).where(and(eq(aiDeskSpend.desk, desk), eq(aiDeskSpend.month, month))).limit(1)
  return row ?? { desk, month, jobs: 0, modelCalls: 0, inputTokens: 0, cachedTokens: 0, outputTokens: 0, costMicroUsd: 0, failed: 0, alertedNearAt: null, alertedCapAt: null, updatedAt: new Date(0) }
}

/** Whether a desk may work now, and where its month stands. The month is read fresh every time */
export async function deskState(desk: AiDeskId): Promise<DeskState> {
  if (AI_DESKS[desk].runs === 'itself') return await itself.get(desk)?.() ?? { on: false, why: 'switched_off', spentPesewas: 0, capPesewas: 0, near: false }
  const [rules, month, r] = await Promise.all([rulesNow(AI_DESK_RULES[desk]!), deskMonth(desk), rates()])
  const env = conciergeEnv()
  return staffState(rules, { keySet: env.keySet, tested: deskTested(desk, env) }, microUsdToPesewas(month.costMicroUsd, r))
}

/** Why a desk can't be shown a photo now, or null when it can: for a page that offers it, before anyone asks (#1264) */
export async function deskSees(desk: AiDeskId): Promise<AiRefusal | null> {
  if (!AI_DESKS[desk].photos) return 'no_photos'
  return (await deskState(desk)).why ?? (photoLimits(await rulesNow(AI_DESK_RULES[desk]!)) ? null : 'photos_off')
}

export interface DeskAsk extends DeskWork {
  /** A desk that runs itself brings its own limits; the rest follow System → AI desks */
  limits?: DeskLimits
  /** What the work is about, by our own id or code: the task names it when the desk can't do it */
  about?: { type: string, id: string }
  /** The feature has its own way on when the desk can't do it (a reply's own words, #1361), as the planner has: nothing is left for a person. It is counted and traced as ever */
  otherwise?: true
}
/** `task`: what was left for a person, when the desk couldn't do it; null when nothing was, or it couldn't be kept */
export type DeskAnswer = (TurnResult & { refused?: undefined, task: string | null }) | { refused: AiRefusal, task: string | null }

const NO_USE = { inputTokens: 0, cachedTokens: 0, outputTokens: 0 }

/** Asks a desk's model. A refusal is an answer (`refused`); a provider that fails throws `TurnError`, after it is counted and traced */
export async function askDesk(ask: DeskAsk): Promise<DeskAnswer> {
  const { desk } = ask
  const own = AI_DESKS[desk].runs === 'desk'
  const env = conciergeEnv()
  const leaves = own && !ask.otherwise
  const left = async (why: AiRefusal) => leaves ? await leaveTask({ desk, why, title: DESK_PROMPTS[ask.prompt].job, about: ask.about }) : null
  const problem: DeskProblem | null = deskProblem(ask) ?? await deskState(desk).then(s => (s.why ? { why: s.why } : null))
  if (problem) {
    await traceDesk('ai.refused', ask, { model: env.model, reason: problem.why, tool: problem.tool })
    return { refused: problem.why, task: await left(problem.why) }
  }
  const rules = own ? await rulesNow(AI_DESK_RULES[desk]!) : null
  const photos = rules ? photoLimits(rules) : undefined
  const photo = photoProblem(ask, photos)
  if (photo) {
    await traceDesk('ai.refused', ask, { model: env.model, reason: photo.why })
    return { refused: photo.why, task: await left(photo.why) }
  }
  const limits = rules ? { ...rules, photos } : ask.limits
  if (!limits) throw new Error(`${desk} needs its limits`)
  let r: TurnResult | null = null
  let broke: unknown
  try {
    r = await runDeskWork(ask, {
      call: modelCall({ provider: env.provider, apiKey: env.key, baseUrl: env.baseUrl }),
      model: env.model,
      limits,
      onRefused: p => traceDesk('ai.refused', ask, { model: env.model, reason: p.why, tool: p.tool })
    })
  }
  catch (e) {
    broke = e
  }
  // The calls before one that failed were billed (D251)
  const used = r ?? (broke instanceof TurnError ? broke : { usage: NO_USE, calls: 0 })
  const answered = !!r?.reply
  if (rules) await count(desk, rules, used.usage, used.calls, !answered)
  await traceDesk(answered ? 'ai.answered' : 'ai.failed', ask, { model: env.model, calls: used.calls, ...(answered ? {} : { reason: noAnswerReason(r, limits.modelCalls) }) })
  const task = leaves && !answered ? await leaveTask({ desk, why: 'failed', title: DESK_PROMPTS[ask.prompt].job, about: ask.about }) : null
  if (!r) throw Object.assign(broke as Error, { task })
  return { ...r, task }
}

/** One line in the event log a call: the desk, its instructions and their version, the model. Never a word that was said (D402) */
async function traceDesk(action: 'ai.answered' | 'ai.refused' | 'ai.failed', ask: DeskAsk, facts: { model: string, calls?: number, reason?: string, tool?: string }) {
  await trace({
    action,
    kind: 'system',
    level: 'platform',
    outcome: action === 'ai.answered' ? 'success' : 'failure',
    subject: { type: 'ai_desk', id: ask.desk },
    facts: { desk: ask.desk, prompt: ask.prompt, promptVersion: DESK_PROMPTS[ask.prompt].version, ...facts }
  })
}

async function count(desk: AiDeskId, rules: AiDeskRules, usage: TurnResult['usage'], calls: number, failed: boolean) {
  const r = await rates()
  const cost = costMicroUsd(usage, r)
  const add = { jobs: 1, modelCalls: calls, inputTokens: usage.inputTokens, cachedTokens: usage.cachedTokens, outputTokens: usage.outputTokens, costMicroUsd: cost, failed: failed ? 1 : 0 }
  const [spend] = await getAdminDB().insert(aiDeskSpend).values({ desk, month: conciergeMonth(new Date()), ...add }).onConflictDoUpdate({
    target: [aiDeskSpend.desk, aiDeskSpend.month],
    set: {
      jobs: sql`${aiDeskSpend.jobs} + 1`,
      modelCalls: sql`${aiDeskSpend.modelCalls} + ${add.modelCalls}`,
      inputTokens: sql`${aiDeskSpend.inputTokens} + ${add.inputTokens}`,
      cachedTokens: sql`${aiDeskSpend.cachedTokens} + ${add.cachedTokens}`,
      outputTokens: sql`${aiDeskSpend.outputTokens} + ${add.outputTokens}`,
      costMicroUsd: sql`${aiDeskSpend.costMicroUsd} + ${add.costMicroUsd}`,
      failed: sql`${aiDeskSpend.failed} + ${add.failed}`,
      updatedAt: new Date()
    }
  }).returning()
  if (spend) await tellSpend(spend, rules, r)
}

/** At the alert percent and at the cap the attention emails (D83) get one note each a month, claimed first so it goes once, as the concierge's do (D251) */
async function tellSpend(spend: typeof aiDeskSpend.$inferSelect, rules: AiDeskRules, r: ConciergeSettings) {
  const s = staffState({ ...rules, switch: 'on' }, { keySet: true, tested: true }, microUsdToPesewas(spend.costMicroUsd, r))
  if (!s.near) return
  const over = s.why === 'over_cap'
  const config = useRuntimeConfig()
  const to = attentionRecipients()
  const from = String(config.public.appNotifyEmail || process.env.NUXT_APP_NOTIFY_EMAIL || '')
  // No one to tell yet: leave the month unstamped, so the note goes once they are set
  if (!to.length || !from) return
  const column = over ? aiDeskSpend.alertedCapAt : aiDeskSpend.alertedNearAt
  const [claimed] = await getAdminDB().update(aiDeskSpend).set(over ? { alertedCapAt: new Date() } : { alertedNearAt: new Date() })
    .where(and(eq(aiDeskSpend.desk, spend.desk), eq(aiDeskSpend.month, spend.month), sql`${column} is null`)).returning({ desk: aiDeskSpend.desk })
  if (!claimed) return
  const { name } = AI_DESKS[spend.desk as AiDeskId]
  const [spent, cap] = [cedisText(s.spentPesewas), cedisText(s.capPesewas)]
  const base = String(config.public.baseURL || process.env.NUXT_APP_URL || '').replace(/\/$/, '')
  const text = [
    over
      ? `The ${name} desk has spent ${spent} this month, its cap of ${cap}. It has stopped until the 1st, and its work waits for a person.`
      : `The ${name} desk has spent ${spent} of this month's ${cap} cap. At the cap it stops until the 1st, and its work waits for a person.`,
    '\nPaid from 82Brands profit (D435).',
    `\nTo raise the cap or see its work: ${base}/admin/82brands/system/ai-desks`
  ].join('\n')
  try {
    const res = await resendInstance.emails.send({ from: `${siteBrand().name} <${from}>`, to, subject: brandSubject(over ? `the ${name} desk reached this month's cap (${cap})` : `the ${name} desk has used ${rules.alertPercent}% of this month's cap`), text })
    if (res.error) console.error(`[ai] cap email not sent: ${res.error.name ?? 'refused'}`)
  }
  catch (e) {
    console.error(`[ai] cap email not sent: ${String((e as Error)?.message ?? e).slice(0, 120)}`)
  }
}
