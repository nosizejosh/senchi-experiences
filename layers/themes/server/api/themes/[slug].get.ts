import { and, eq, ne } from 'drizzle-orm'
import { theme } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { buildThemePage } from '../../utils/themePage'
import { consentToken } from '../../utils/consentToken'
import { groupSizeOf } from '../../../../catalogue/server/utils/planQuote'
import { interestConsentSentence } from '../../../shared/utils/wording'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { privacyVersion, RETENTION_RULES } from '../../../../booking/shared/utils/retentionRules'

/**
 * GET /api/themes/:slug — public (#25). One bookable or interest-list theme
 * with everything its page needs: tokens, wording, FAQs, and the bundle's
 * stops with their partner and guest price where the product is published.
 * `quoteAboveGuests` is its host's own group size (#674, D295).
 * Hidden or unknown themes are 404. Platform content only (D24, D27).
 * `consentToken` signs the "Tell me when" sentence this page shows and the
 * privacy notice's version (#493, D174), so a sign-up sent after the words
 * change is still kept with them. Made fresh on every request (the page
 * itself is cached), and only by this public route: the draft preview's
 * words were never shown.
 */
const SLUG = /^[a-z0-9-]{2,60}$/

const themePage = defineCachedFunction(async (slug: string) => {
  const [row] = await getAdminDB()
    .select()
    .from(theme)
    .where(and(eq(theme.slug, slug), ne(theme.status, 'hidden')))
    .limit(1)
  return row ? { ...await buildThemePage(row), quoteAboveGuests: await groupSizeOf((row.defaultBundle ?? []).map(i => i.product)), sentence: interestConsentSentence(row) } : null
}, {
  name: 'theme-by-slug',
  maxAge: 300,
  swr: true,
  // Prefixed: Nitro keeps the calls in flight in a plain object, so a slug
  // that is an Object property name (`/constructor`) found a "pending" call
  // that was never made and threw (#880, docs/learnings.md)
  getKey: (slug: string) => `slug-${slug}`
})

export default defineEventHandler(async (event) => {
  const slug = getRouterParam(event, 'slug') ?? ''
  if (!SLUG.test(slug)) throw createError({ statusCode: 404, statusMessage: 'Theme not found' })
  const page = await themePage(slug)
  if (!page) throw createError({ statusCode: 404, statusMessage: 'Theme not found' })
  const { sentence, ...rest } = page
  return { ...rest, consentToken: consentToken(slug, sentence, privacyVersion(await rulesNow(RETENTION_RULES))) }
})
