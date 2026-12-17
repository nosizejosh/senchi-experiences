import { eq } from 'drizzle-orm'
import { platformSetting } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { splitSettingsFrom, type SplitSettings } from '../../shared/utils/split'

/**
 * The split-payment numbers (#548, D191): the `groups.split` platform
 * setting over the defaults in `split.ts`, kept for a minute so each request
 * doesn't read the database. System → Groups and split payment saves it and
 * clears this. A saved value that fails the check is ignored, whole.
 */
export const SPLIT_SETTINGS_KEY = 'groups.split'
let cached: { at: number, settings: SplitSettings, updatedAt: string | null } | null = null

export async function getSplitSettingsWithMeta(): Promise<{ settings: SplitSettings, updatedAt: string | null }> {
  if (cached && Date.now() - cached.at < 60_000) return cached
  const [row] = await getAdminDB().select({ value: platformSetting.value, updatedAt: platformSetting.updatedAt }).from(platformSetting).where(eq(platformSetting.key, SPLIT_SETTINGS_KEY)).limit(1)
  cached = { at: Date.now(), settings: splitSettingsFrom(row?.value), updatedAt: row?.updatedAt ? row.updatedAt.toISOString() : null }
  return cached
}

export const getSplitSettings = async () => (await getSplitSettingsWithMeta()).settings

export function clearSplitSettings() {
  cached = null
}
