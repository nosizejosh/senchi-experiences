import { askHelpEnv } from '../../../utils/askHelpEnv'
import { desc, gte, sql } from 'drizzle-orm'
import { helpQuestion } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { trace } from '~~/layers/activity/server/utils/trace'
import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { microUsdToPesewas } from '../../../../../concierge/shared/utils/concierge'
import { getConciergeSettings } from '../../../../../concierge/server/utils/conciergeSettings'
import { ASK_HELP_LIMITS, askHelpCapState } from '../../../../shared/utils/askHelp'
import { askHelpMonthSpend, getAskHelpSettings, providerName } from '../../../utils/askHelpService'

/**
 * GET /api/admin/ask-help — sys-admins only (#666, D269): the switch, this
 * month against the cap, and the last 30 days' questions with how each
 * ended, so unanswered ones show where the manual is thin. The questions are
 * people's own words (contact details taken out), so each read is in the
 * audit log. Never the key. The settings are `rules.ask_help` (D278), read
 * and saved through /api/admin/rules/ask_help.
 */
export default defineEventHandler(async (event) => {
  const admin = await requireSysAdmin(event)
  const env = askHelpEnv()
  const [{ settings }, spend, { settings: rates }] = await Promise.all([getAskHelpSettings({ fresh: true }), askHelpMonthSpend(), getConciergeSettings()])
  const since = new Date(Date.now() - ASK_HELP_LIMITS.keepDays * 86_400_000)
  const rows = await getAdminDB().select({
    id: helpQuestion.id,
    readers: helpQuestion.readers,
    question: helpQuestion.question,
    outcome: helpQuestion.outcome,
    sources: helpQuestion.sources,
    sectionsSent: helpQuestion.sectionsSent,
    costMicroUsd: helpQuestion.costMicroUsd,
    askedAt: helpQuestion.askedAt
  }).from(helpQuestion).where(gte(helpQuestion.askedAt, since)).orderBy(sql`${helpQuestion.outcome} = 'answered'`, desc(helpQuestion.askedAt)).limit(200)
  await trace({ action: 'help.questions_read', userId: admin.id, subject: { type: 'help_question', id: 'list' }, facts: { count: rows.length } })
  const spentPesewas = microUsdToPesewas(spend.costMicroUsd, rates)
  return {
    status: { enabled: env.enabled, keySet: env.keySet, provider: env.provider, providerName: providerName(env.provider), model: env.model, standIn: !!env.baseUrl },
    month: {
      month: spend.month,
      spentPesewas,
      capPesewas: settings.capCedis * 100,
      state: askHelpCapState(spentPesewas, settings),
      questions: spend.questions,
      answered: spend.answered,
      notCovered: spend.notCovered,
      errors: spend.errors
    },
    questions: rows.map(r => ({ ...r, costPesewas: microUsdToPesewas(r.costMicroUsd, rates), askedAt: r.askedAt.toISOString() }))
  }
})
