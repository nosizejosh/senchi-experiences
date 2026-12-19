import { askHelpEnv } from '../../../utils/askHelpEnv'
import { desc, gte, sql } from 'drizzle-orm'
import { helpQuestion } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { microUsdToPesewas } from '../../../../../concierge/shared/utils/concierge'
import { getConciergeSettings } from '../../../../../concierge/server/utils/conciergeService'
import { ASK_HELP_BOUNDS, ASK_HELP_LABELS, ASK_HELP_LIMITS, askHelpCapState } from '../../../../shared/utils/askHelp'
import { askHelpMonthSpend, askHelpSettingsHistory, getAskHelpSettings, providerName } from '../../../utils/askHelpService'

/**
 * GET /api/admin/ask-help — sys-admins only (#666, D269): the switch, the
 * settings and their history, this month against the cap, and the last 30
 * days' questions with how each ended, so unanswered ones show where the
 * manual is thin. The questions are people's own words (contact details
 * taken out), so each read is in the audit log. Never the key.
 */
export default defineEventHandler(async (event) => {
  const admin = await requireSysAdmin(event)
  const env = askHelpEnv()
  const [{ settings, updatedAt }, spend, history, { settings: rates }] = await Promise.all([getAskHelpSettings({ fresh: true }), askHelpMonthSpend(), askHelpSettingsHistory(), getConciergeSettings()])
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
  await logAuditEvent({ userId: admin.id, category: 'platform', action: 'help.questions_read', targetType: 'help_question', targetId: 'list', status: 'success', details: JSON.stringify({ count: rows.length }) })
  const spentPesewas = microUsdToPesewas(spend.costMicroUsd, rates)
  return {
    status: { enabled: env.enabled, keySet: env.keySet, provider: env.provider, providerName: providerName(env.provider), model: env.model, standIn: !!env.baseUrl },
    settings,
    labels: ASK_HELP_LABELS,
    bounds: ASK_HELP_BOUNDS,
    updatedAt,
    history,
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
