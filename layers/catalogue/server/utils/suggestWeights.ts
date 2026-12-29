import { eq } from 'drizzle-orm'
import { platformSetting } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { settingStore } from '~~/server/utils/settingStore'
import { mergeWeights, type SuggestWeights } from '../../shared/utils/staySuggest'

/**
 * The points the stay suggestions give (#216): the `stay_suggest.weights`
 * platform setting over the defaults in `staySuggest.ts`, kept for a minute
 * so every guest request doesn't read the database. Saving clears it.
 */
export const SUGGEST_WEIGHTS_KEY = 'stay_suggest.weights'
const store = settingStore<{ weights: SuggestWeights, updatedAt: string | null }>(60_000)

export async function getSuggestWeightsWithMeta(): Promise<{ weights: SuggestWeights, updatedAt: string | null }> {
  return store.get(SUGGEST_WEIGHTS_KEY, async () => {
    const [row] = await getAdminDB().select({ value: platformSetting.value, updatedAt: platformSetting.updatedAt }).from(platformSetting).where(eq(platformSetting.key, SUGGEST_WEIGHTS_KEY)).limit(1)
    return { weights: mergeWeights(row?.value), updatedAt: row?.updatedAt ? row.updatedAt.toISOString() : null }
  })
}

export async function getSuggestWeights(): Promise<SuggestWeights> {
  return (await getSuggestWeightsWithMeta()).weights
}

export function clearSuggestWeights() {
  store.drop()
}
