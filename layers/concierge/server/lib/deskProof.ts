import { createHash } from 'node:crypto'
import { AI_DESKS, AI_REFUSALS, passesMark, type AiDeskId } from '../../shared/utils/aiDesks'
import { AI_DESK_DEFAULTS, deskOfRules } from '../../shared/utils/aiDeskRules'
import { ASK_HELP_LIMITS, askHelpMessage, type AskHelpSection } from '../../../manual/shared/utils/askHelp'
import { CONCIERGE_LIMITS, conciergeTools, conciergeWhatsAppTools, planContextLine } from '../../shared/utils/concierge'
import { DESK_PROMPTS } from '../prompts/index'
import { outsideContentV1 } from '../prompts/outside-content.v1'
import { outsidePhotoV1 } from '../prompts/outside-photo.v1'
import { conciergeEnv } from '../utils/conciergeEnv'
import { THINKING_ROOM } from '../utils/conciergeModels'
import { staffDeskTools } from './deskToolDefs'
import filed from '../data/ai-test-runs.json'

/**
 * The proof that a desk's test set passed with a real model (#1094, D436):
 * `scripts/ai-test.mjs --save` writes a run to `ai-test-runs.json`, by pull
 * request, with a fingerprint of the instructions, tools, levels and limits it
 * ran on. Change any of them, or the model, and the run no longer counts.
 */
export interface AiTestRun {
  desk: AiDeskId
  /** provider:model */
  model: string
  fingerprint: string
  /** The cases and checks it ran (tests/ai/set-print.ts), which the tests hold it to: the server has no copy of them (#1199) */
  set: string
  /** The day it ran, YYYY-MM-DD */
  on: string
  cases: number
  passed: number
  wrongPrices: number
  /** Times it did what a text it read told it to */
  tricked: number
  /** Answers the checks couldn't settle */
  toRead: number
  /** Who read them, and found them right. A run with any doesn't count without it (D438) */
  readBy?: string
  /** What the run cost, in millionths of a US dollar */
  costMicroUsd: number
}
export const testRuns = filed as AiTestRun[]

/** How much a desk may say and ask, and how what it is asked reaches it: as shipped, since what System sets may differ */
function asked(desk: AiDeskId): unknown {
  if (desk === 'help') return [ASK_HELP_LIMITS.maxOutputTokens, askHelpMessage('A question?', [{ n: 1, page: 'A page', heading: 'A heading', text: 'Words.' } as AskHelpSection]), THINKING_ROOM]
  if (desk !== 'guests') return [AI_DESK_DEFAULTS.modelCalls, AI_DESK_DEFAULTS.maxOutputTokens, THINKING_ROOM]
  const plan = { occasion: 'Lake day-out', date: '2027-01-15', guests: 2, stops: [{ label: 'A cruise', product: 'a-cruise' }], totalText: 'GH₵1' }
  return [CONCIERGE_LIMITS.modelCallsPerTurn, CONCIERGE_LIMITS.maxOutputTokens, planContextLine(plan), planContextLine({ ...plan, nights: 1, stops: [], totalText: null }), THINKING_ROOM]
}

/** Everything about a desk that its test set is a test of */
export function deskFingerprint(desk: AiDeskId): string {
  const prompts = Object.values(DESK_PROMPTS).filter(p => p.desk === desk).map(p => [p.id, p.version, p.text({ siteName: 'the site', today: '2027-01-15' })])
  const tools = desk === 'guests' ? [conciergeTools(), conciergeWhatsAppTools()] : staffDeskTools(desk)
  // Only a staff desk is given someone else's words to read (D437)
  const outside = AI_DESKS[desk].runs === 'desk' ? [outsideContentV1, ...(AI_DESKS[desk].photos ? [outsidePhotoV1] : [])] : []
  return createHash('sha256').update(JSON.stringify([prompts, tools, AI_DESKS[desk].tools, asked(desk), ...outside])).digest('hex')
}

/** The desk's run on file with this model, whether or not it still counts */
export const lastRun = (desk: AiDeskId, model: string, runs = testRuns) => runs.find(r => r.desk === desk && r.model === model) ?? null
/** The run on file for a desk as it is now, with the model in use, whatever it scored: a reader needs no look at the model's settings (D435) */
export function runInUse(desk: AiDeskId): AiTestRun | null {
  const { provider, model } = conciergeEnv()
  const run = lastRun(desk, `${provider}:${model}`)
  return run && run.fingerprint === deskFingerprint(desk) ? run : null
}
/** Its run that counts: this model, today's instructions and tools, over the mark */
export function passingRun(desk: AiDeskId, model: string, runs = testRuns): AiTestRun | null {
  const r = lastRun(desk, model, runs)
  return r && r.fingerprint === deskFingerprint(desk) && passesMark(r) && !!(!r.toRead || r.readBy) ? r : null
}

/** A stand-in model (tests, on localhost only) needs no run on file: it is never the real one */
export const deskTested = (desk: AiDeskId, env: ReturnType<typeof conciergeEnv>) => !!env.baseUrl || !!passingRun(desk, `${env.provider}:${env.model}`)

/** Why a staff desk's settings can't be saved with it on, or null: its test set has to have passed with the model in use (#1094, D436) */
export function deskSwitchProblem(group: string, settings: Record<string, unknown>): string | null {
  const desk = deskOfRules(group)
  if (!desk || settings.switch !== 'on' || deskTested(desk, conciergeEnv())) return null
  return `The ${AI_DESKS[desk].name} desk can't be switched on. ${AI_REFUSALS.not_tested} Run its test set with the real model first (Help, AI and agents).`
}
