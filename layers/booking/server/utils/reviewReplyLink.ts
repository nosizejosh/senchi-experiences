import { eq, sql } from 'drizzle-orm'
import { platformSetting, settingChange } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { trace } from '../../../activity/server/utils/trace'
import { googleLink, offersGoogle, REVIEW_REPLY_RULES } from '../../shared/utils/reviewReply'

/**
 * A host's own Google review link (#1098, D492): a setting of that host's
 * alone, with no platform value to fall back on, since one business's reviews
 * are never another's. Kept with the other settings, with its history. No
 * link: no step on any guest's page.
 */
const keyOf = (organizationId: string) => `review-link@${organizationId}`
const urlIn = (value: unknown) => { const u = (value as { url?: unknown } | null)?.url; return typeof u === 'string' ? googleLink(u) : null }

export async function hostLink(organizationId: string): Promise<{ url: string | null, updatedAt: string | null }> {
  const [row] = await getAdminDB().select().from(platformSetting).where(eq(platformSetting.key, keyOf(organizationId))).limit(1)
  return { url: urlIn(row?.value), updatedAt: row?.updatedAt.toISOString() ?? null }
}

export async function saveHostLink(organizationId: string, input: { url: string | null, reason: string, basedOn: string | null }, userId: string) {
  const url = input.url?.trim() ? googleLink(input.url) : null
  if (input.url?.trim() && !url) throw createError({ statusCode: 422, statusMessage: 'That isn\'t a Google review link. In your Google Business Profile, press Ask for reviews and copy the link: it starts with g.page/r/.' })
  const reason = input.reason.trim()
  if (reason.length < 3 || reason.length > 300) throw createError({ statusCode: 400, statusMessage: 'Say why, in a few words (up to 300 characters).' })
  const key = keyOf(organizationId)
  await getAdminDB().transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`platform_setting:${key}`}))`)
    const [row] = await tx.select().from(platformSetting).where(eq(platformSetting.key, key)).limit(1)
    if ((row?.updatedAt.toISOString() ?? null) !== input.basedOn) throw createError({ statusCode: 409, statusMessage: 'Someone saved this link since you opened it. Reload the page to see theirs.' })
    const before = urlIn(row?.value)
    if (before === url) throw createError({ statusCode: 400, statusMessage: 'Nothing changed.' })
    const set = { value: { url }, updatedBy: userId, updatedAt: new Date() }
    await tx.insert(platformSetting).values({ key, ...set }).onConflictDoUpdate({ target: platformSetting.key, set })
    await tx.insert(settingChange).values({ key, before: { url: before }, after: { url }, reason, changedBy: userId })
    await trace({ action: 'rating.google_link_changed', userId, subject: { type: 'organization', id: organizationId }, change: [{ field: 'googleReviewLink' }], words: { reason } }, tx)
  })
  return hostLink(organizationId)
}

/** What the guest's page may offer after these stars, or null: switched on, good enough, and the host has a link. Opening it is the guest's own doing: nothing about them goes with it */
export async function googleStep(organizationId: string, host: string, stars: Array<number | null>): Promise<{ url: string, host: string } | null> {
  if (!offersGoogle(stars, await rulesNow(REVIEW_REPLY_RULES))) return null
  const { url } = await hostLink(organizationId)
  return url ? { url, host } : null
}
