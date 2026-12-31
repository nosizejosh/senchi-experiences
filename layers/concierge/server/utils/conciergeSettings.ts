import { eq } from 'drizzle-orm'
import { conciergeSpend, platformSetting } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { conciergeMonth, conciergeWithDefaults, type ConciergeSettings } from '../../shared/utils/concierge'

/**
 * System → Concierge's cap and the model's prices (D251), and the guests'
 * month: read by the concierge, Ask Help and the gateway (#1093), which counts
 * every desk at these prices. Saved in `conciergeService.ts`.
 */
export const CONCIERGE_KEY = 'concierge'

/* Kept 15 seconds in each process and dropped on a save here */
let cached: { at: number, value: { settings: ConciergeSettings, updatedAt: string | null } } | null = null
export async function getConciergeSettings(opts: { fresh?: boolean } = {}) {
  if (!opts.fresh && cached && Date.now() - cached.at < 15_000) return structuredClone(cached.value)
  const [row] = await getAdminDB().select().from(platformSetting).where(eq(platformSetting.key, CONCIERGE_KEY)).limit(1)
  const value = { settings: conciergeWithDefaults(row?.value), updatedAt: row ? row.updatedAt.toISOString() : null }
  cached = { at: Date.now(), value }
  return structuredClone(value)
}
export function clearConciergeSettings() {
  cached = null
}

/** This month's counters (a row of zeros before the first conversation) */
export async function monthSpend(month = conciergeMonth(new Date())) {
  const [row] = await getAdminDB().select().from(conciergeSpend).where(eq(conciergeSpend.month, month)).limit(1)
  return row ?? { month, conversations: 0, turns: 0, modelCalls: 0, inputTokens: 0, cachedTokens: 0, outputTokens: 0, costMicroUsd: 0, fallbacks: 0, alertedNearAt: null, alertedCapAt: null, updatedAt: new Date(0) }
}
