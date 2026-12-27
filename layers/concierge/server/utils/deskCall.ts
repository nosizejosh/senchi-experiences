import type { AiDeskId, AiRefusal, AiToolName } from '../../shared/utils/aiDesks'
import { AI_DESKS, aiCallProblem, isAiTool } from '../../shared/utils/aiDesks'
import { DESK_PROMPTS, type DeskPromptId } from '../prompts/index'
import type { PromptContext } from '../prompts/types'
import { runTurn, type ModelCall, type ModelMessage, type ModelTool, type TurnResult } from './conciergeModels'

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
}
export interface DeskLimits { modelCalls: number, maxOutputTokens: number, timeoutSeconds: number }
export interface DeskProblem { why: AiRefusal, tool?: AiToolName }

/** What the gateway refuses before the model is asked, whatever the switch and the cap say */
export const deskProblem = (w: DeskWork): DeskProblem | null =>
  aiCallProblem({ desk: w.desk, promptDesk: DESK_PROMPTS[w.prompt].desk, tools: w.tools.map(t => t.name) })

/** Runs work that `deskProblem()` let through. A tool the model asks for that it wasn't given never runs: the model is told, and `onRefused` hears */
export async function runDeskWork(w: DeskWork, o: { call: ModelCall, model: string, limits: DeskLimits, onRefused?: (p: DeskProblem) => Promise<void> | void }): Promise<TurnResult> {
  const problem = deskProblem(w)
  if (problem) throw new Error(`refused: ${problem.why}`)
  const given = new Set(w.tools.map(t => t.name))
  return runTurn({
    call: o.call,
    model: o.model,
    system: DESK_PROMPTS[w.prompt].text(w.context),
    tools: w.tools,
    history: w.history,
    maxCalls: o.limits.modelCalls,
    maxOutputTokens: o.limits.maxOutputTokens,
    exec: async (name, args) => {
      if (given.has(name)) return w.exec(name, args)
      // The model can write any name, a person's too: only one of ours is passed on
      await o.onRefused?.({ why: 'not_its_tool', ...(isAiTool(name) ? { tool: name } : {}) })
      return JSON.stringify({ refused: `There is no tool called ${name}.` })
    },
    signal: AbortSignal.timeout(o.limits.timeoutSeconds * 1000)
  })
}

/** The desk's tools and levels, for System → AI desks */
export const deskToolList = (desk: AiDeskId) => Object.entries(AI_DESKS[desk].tools).map(([name, level]) => ({ name: name as AiToolName, level: level! }))
