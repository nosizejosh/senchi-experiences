import { eq } from 'drizzle-orm'
import { conciergeSpend, platformSetting } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { settingStore } from '~~/server/utils/settingStore'
import { conciergeMonth, conciergeWithDefaults, type ConciergeSettings } from '../../shared/utils/concierge'

/**
 * System → Concierge's cap and the model's prices (D251), and the guests'
 * month: read by the concierge, Ask Help and the gateway (#1093), which counts
 * every desk at these prices. Saved in `conciergeService.ts`.
 */
export const CONCIERGE_KEY = 'concierge'

/* Kept 15 seconds in each process and dropped on a save here; a read that began before the save isn't kept after it (#1135) */
const store = settingStore<{ settings: ConciergeSettings, updatedAt: string | null }>(15_000)
export const getConciergeSettings = (opts: { fresh?: boolean } = {}) => store.get(CONCIERGE_KEY, async () => {
  const [row] = await getAdminDB().select().from(platformSetting).where(eq(platformSetting.key, CONCIERGE_KEY)).limit(1)
  return { settings: conciergeWithDefaults(row?.value), updatedAt: row ? row.updatedAt.toISOString() : null }
}, opts.fresh)
export const clearConciergeSettings = () => store.drop()

/** This month's counters (a row of zeros before the first conversation) */
export async function monthSpend(month = conciergeMonth(new Date())) {
  const [row] = await getAdminDB().select().from(conciergeSpend).where(eq(conciergeSpend.month, month)).limit(1)
  return row ?? { month, conversations: 0, turns: 0, modelCalls: 0, inputTokens: 0, cachedTokens: 0, outputTokens: 0, costMicroUsd: 0, fallbacks: 0, alertedNearAt: null, alertedCapAt: null, updatedAt: new Date(0) }
}
