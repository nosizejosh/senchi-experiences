import { eq } from 'drizzle-orm'
import { platformSetting } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { mergeWeights, type SuggestWeights } from '../../shared/utils/staySuggest'

/**
 * The points the stay suggestions give (#216): the `stay_suggest.weights`
 * platform setting over the defaults in `staySuggest.ts`, kept for a minute
 * so every guest request doesn't read the database. Saving clears it.
 */
export const SUGGEST_WEIGHTS_KEY = 'stay_suggest.weights'
let cached: { at: number, weights: SuggestWeights, updatedAt: string | null } | null = null

export async function getSuggestWeightsWithMeta(): Promise<{ weights: SuggestWeights, updatedAt: string | null }> {
  if (cached && Date.now() - cached.at < 60_000) return cached
  const [row] = await getAdminDB().select({ value: platformSetting.value, updatedAt: platformSetting.updatedAt }).from(platformSetting).where(eq(platformSetting.key, SUGGEST_WEIGHTS_KEY)).limit(1)
  cached = { at: Date.now(), weights: mergeWeights(row?.value), updatedAt: row?.updatedAt ? row.updatedAt.toISOString() : null }
  return cached
}

export async function getSuggestWeights(): Promise<SuggestWeights> {
  return (await getSuggestWeightsWithMeta()).weights
}

export function clearSuggestWeights() {
  cached = null
}
