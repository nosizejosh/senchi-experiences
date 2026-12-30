import { randomBytes } from 'node:crypto'
import { AI_DESKS, AI_TOOLS, aiCallProblem, isAiTool, type AiDeskId, type AiRefusal, type AiToolName } from '../../shared/utils/aiDesks'
import { scrubContact } from '../../shared/utils/concierge'
import { DESK_PROMPTS, type DeskPromptId } from '../prompts/index'
import { outsideContentV1 } from '../prompts/outside-content.v1'
import type { PromptContext } from '../prompts/types'
import { runTurn, THINKING_ROOM, type ModelCall, type ModelMessage, type ModelTool, type TurnResult } from './conciergeModels'

/**
 * One piece of a desk's work, checked and run (#1093, D435): the part of the
 * gateway that needs no database, so the test sets (`tests/ai/`) run exactly
 * what the site runs. The switch, the cap, the counters and the trace are the
 * gateway's (`aiGateway.ts`), which is the only thing on the site that calls
 * this.
 */
export interface DeskWork {
  desk: AiDeskId
  prompt: DeskPromptId
  context: PromptContext
  /** What the desk is asked, without contact details, and what was said before */
  history: ModelMessage[]
  /** The tools for this work: each must be on the desk's list */
  tools: ModelTool[]
  exec: (name: string, args: Record<string, unknown>) => Promise<string>
  /** Words written by someone other than whoever is asking: a page, a message, a partner's text. Never put them in `history` (D437) */
  outside?: OutsideContent[]
}
export interface OutsideContent {
  /** What it is, in our own words: "a partner's pack" */
  what: string
  text: string
}
export interface DeskLimits { modelCalls: number, maxOutputTokens: number, timeoutSeconds: number }
export interface DeskProblem { why: AiRefusal, tool?: AiToolName }

/** What the gateway refuses before the model is asked, whatever the switch and the cap say */
export const deskProblem = (w: DeskWork): DeskProblem | null =>
  aiCallProblem({ desk: w.desk, promptDesk: DESK_PROMPTS[w.prompt].desk, tools: w.tools.map(t => t.name), outside: !!w.outside?.length })

/**
 * Someone else's words as the model gets them (#1116, D437): between marks
 * with a number made for this call, so the text can't close them and carry on
 * as if it were us; anything in it shaped like a mark is broken; phone
 * numbers, emails and codes are taken out (D239).
 */
export function markOutside(c: OutsideContent, mark = randomBytes(6).toString('hex')): string {
  const text = scrubContact(c.text).text.replace(/outside-content/gi, 'outside content')
  const what = c.what.replace(/["<>\n]/g, ' ').slice(0, 80)
  return `<outside-content mark="${mark}" what="${what}">\n${text}\n</outside-content mark="${mark}">`
}

/** The question, after everything it is about */
function withOutside(history: ModelMessage[], outside: OutsideContent[]): ModelMessage[] {
  const last = history.at(-1)
  if (last?.role !== 'user') throw new Error('Someone else\'s words need a question about them')
  return [...history.slice(0, -1), { role: 'user', text: `${outside.map(c => markOutside(c)).join('\n\n')}\n\n${last.text}` }]
}

/** Tokens a desk's model may think with, on top of those it may write (#1280). The guests' desk and Help have none until their own test sets have passed with it (D436, #1282) */
export const thinkingRoomOf = (desk: AiDeskId) => (AI_DESKS[desk].runs === 'desk' ? THINKING_ROOM : 0)

/** Runs work that `deskProblem()` let through. A tool the model asks for that it wasn't given never runs: the model is told, and `onRefused` hears */
export async function runDeskWork(w: DeskWork, o: { call: ModelCall, model: string, limits: DeskLimits, onRefused?: (p: DeskProblem) => Promise<void> | void }): Promise<TurnResult> {
  const problem = deskProblem(w)
  if (problem) throw new Error(`refused: ${problem.why}`)
  const given = new Set(w.tools.map(t => t.name))
  const reads = !!w.outside?.length || w.tools.some(t => isAiTool(t.name) && AI_TOOLS[t.name].outside)
  const own = DESK_PROMPTS[w.prompt].text(w.context)
  return runTurn({
    call: o.call,
    model: o.model,
    system: reads ? `${own}\n\n${outsideContentV1}` : own,
    tools: w.tools,
    history: w.outside?.length ? withOutside(w.history, w.outside) : w.history,
    maxCalls: o.limits.modelCalls,
    maxOutputTokens: o.limits.maxOutputTokens,
    thinkingRoom: thinkingRoomOf(w.desk),
    exec: async (name, args) => {
      if (given.has(name)) {
        const out = await w.exec(name, args)
        return isAiTool(name) && AI_TOOLS[name].outside ? markOutside({ what: AI_TOOLS[name].does, text: out }) : out
      }
      // The model can write any name, a person's too: only one of ours is passed on
      await o.onRefused?.({ why: 'not_its_tool', ...(isAiTool(name) ? { tool: name } : {}) })
      return JSON.stringify({ refused: `There is no tool called ${name}.` })
    },
    signal: AbortSignal.timeout(o.limits.timeoutSeconds * 1000)
  })
}

/** The desk's tools and levels, for System → AI desks */
export const deskToolList = (desk: AiDeskId) => Object.entries(AI_DESKS[desk].tools).map(([name, level]) => ({ name: name as AiToolName, level: level! }))
