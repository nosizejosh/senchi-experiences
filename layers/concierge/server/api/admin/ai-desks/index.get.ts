import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { askHelpMonthSpend } from '../../../../../manual/server/utils/askHelpService'
import { AI_DESK_IDS, AI_DESKS, AI_TOOLS, type AiDeskId } from '../../../../shared/utils/aiDesks'
import { AI_DESK_RULES } from '../../../../shared/utils/aiDeskRules'
import { CONCIERGE_PROVIDERS, conciergeMonth } from '../../../../shared/utils/concierge'
import { DESK_PROMPTS } from '../../../prompts/index'
import { deskFingerprint, lastRun, passingRun } from '../../../lib/deskProof'
import { deskMonth, deskState } from '../../../utils/aiGateway'
import { deskToolList } from '../../../utils/deskCall'
import { recentRefusals } from '../../../utils/deskRefusals'
import { waitingCounts, waitingTasks } from '../../../utils/deskTasks'
import { conciergeEnv } from '../../../utils/conciergeEnv'
import { monthSpend } from '../../../utils/conciergeSettings'

/**
 * GET /api/admin/ai-desks — sys-admins only (#1093, D435): every desk with
 * its switch and why it is off, the month against its cap, its tools and
 * their levels, its instructions' versions, the last calls the gateway
 * refused, and what waits for a person. Never the key, nor a word anyone said
 * to a model beyond the tasks' own.
 */
const testsOf = (id: AiDeskId, model: string) => {
  const run = lastRun(id, model)
  return { passed: !!passingRun(id, model), run: run && { on: run.on, cases: run.cases, passed: run.passed, wrongPrices: run.wrongPrices, tricked: run.tricked, current: run.fingerprint === deskFingerprint(id) } }
}

export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  const env = conciergeEnv()
  const [guests, help, counts, refusals] = await Promise.all([monthSpend(), askHelpMonthSpend(), waitingCounts(), recentRefusals()])
  const desks = await Promise.all(AI_DESK_IDS.map(async (id) => {
    const d = AI_DESKS[id]
    const own = d.runs === 'desk'
    const [state, month, tasks] = await Promise.all([deskState(id), own ? deskMonth(id) : null, own ? waitingTasks(id) : []])
    const work = id === 'guests'
      ? { jobs: guests.turns, modelCalls: guests.modelCalls, failed: guests.fallbacks }
      : id === 'help' ? { jobs: help.questions, modelCalls: null, failed: help.errors } : { jobs: month!.jobs, modelCalls: month!.modelCalls, failed: month!.failed }
    return {
      id, name: d.name, does: d.does, never: d.never, person: d.person, otherwise: d.otherwise,
      /** The group its settings are saved as; null when they are in System → Concierge */
      settings: AI_DESK_RULES[id]?.key ?? null,
      state,
      work,
      tools: deskToolList(id).map(t => ({ ...t, ...AI_TOOLS[t.name] })),
      prompts: Object.values(DESK_PROMPTS).filter(p => p.desk === id).map(p => ({ id: p.id, version: p.version, job: p.job })),
      /** Its last test run on file with the model in use, if any (#1094) */
      tests: testsOf(id, `${env.provider}:${env.model}`),
      refusals: refusals[id] ?? [],
      waiting: counts[id] ?? 0,
      tasks: tasks.map(t => ({ id: t.id, why: t.why, title: t.title, note: t.note, about: t.subjectId ? `${t.subjectType} ${t.subjectId}` : null, times: t.times, lastAt: t.lastAt.toISOString() }))
    }
  }))
  return {
    model: { provider: CONCIERGE_PROVIDERS[env.provider].name, model: env.model, keySet: env.keySet, standIn: !!env.baseUrl },
    month: conciergeMonth(new Date()),
    desks
  }
})
