import { desc, sql } from 'drizzle-orm'
import { conciergeConversation } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { CONCIERGE_LABELS, CONCIERGE_PROVIDERS, capState, conciergeMonth, microUsdToPesewas } from '../../../../shared/utils/concierge'
import { conciergeOn, conciergeSettingsHistory } from '../../../utils/conciergeService'
import { getConciergeSettings, monthSpend } from '../../../utils/conciergeSettings'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { RETENTION_RULES } from '../../../../../booking/shared/utils/retentionRules'
import { CHAT_KEEP_DAYS } from '../../../../../messaging/shared/utils/webhookNotice'
import { conciergeEnv } from '../../../utils/conciergeEnv'

/**
 * GET /api/admin/concierge — sys-admins only (#61, D251): the switch and
 * model, the settings and their history, this month's spend against the cap,
 * and the conversations kept (System → Guests and data says how long): occasion, messages, how each
 * ended and its cost. Never the key; no words here (reading one is its own,
 * audited route).
 */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  const env = conciergeEnv()
  const [{ settings, updatedAt }, spend, history, on] = await Promise.all([getConciergeSettings({ fresh: true }), monthSpend(), conciergeSettingsHistory(), conciergeOn()])
  const db = getAdminDB()
  // Everything still kept: the daily job takes the rest (#664)
  const { conciergeDays } = await rulesNow(RETENTION_RULES)
  const rows = await db.select({
    id: conciergeConversation.id,
    theme: conciergeConversation.theme,
    turns: conciergeConversation.turns,
    outcome: conciergeConversation.outcome,
    costMicroUsd: conciergeConversation.costMicroUsd,
    model: conciergeConversation.model,
    startedAt: conciergeConversation.startedAt,
    lastAt: conciergeConversation.lastAt
  }).from(conciergeConversation).orderBy(desc(conciergeConversation.lastAt)).limit(100)
  const monthStart = new Date(`${conciergeMonth(new Date())}T00:00:00Z`)
  const outcomes = (await db.execute(sql`select outcome, count(*)::int as n from concierge_conversation where started_at >= ${monthStart.toISOString()}::timestamptz group by outcome`)).rows as Array<{ outcome: string, n: number }>
  const spentPesewas = microUsdToPesewas(spend.costMicroUsd, settings)
  return {
    status: {
      on: on.on,
      why: on.why,
      enabled: env.enabled,
      keySet: env.keySet,
      provider: env.provider,
      providerName: CONCIERGE_PROVIDERS[env.provider].name,
      model: env.model,
      standIn: !!env.baseUrl
    },
    /** Days a conversation is kept after its last message, for ones begun now */
    keepDays: conciergeDays,
    /** …and one from WhatsApp, which goes with its chat at the latest (#1398, D546) */
    whatsappKeepDays: Math.min(conciergeDays, CHAT_KEEP_DAYS),
    settings,
    labels: CONCIERGE_LABELS,
    updatedAt,
    history,
    month: {
      month: spend.month,
      spentPesewas,
      capPesewas: settings.capCedis * 100,
      state: capState(spentPesewas, settings),
      conversations: spend.conversations,
      turns: spend.turns,
      modelCalls: spend.modelCalls,
      inputTokens: spend.inputTokens,
      cachedTokens: spend.cachedTokens,
      outputTokens: spend.outputTokens,
      fallbacks: spend.fallbacks,
      outcomes: Object.fromEntries(outcomes.map(o => [o.outcome, o.n]))
    },
    conversations: rows.map(r => ({ ...r, costPesewas: microUsdToPesewas(r.costMicroUsd, settings), startedAt: r.startedAt.toISOString(), lastAt: r.lastAt.toISOString() }))
  }
})
