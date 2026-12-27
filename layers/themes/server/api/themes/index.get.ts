import { asc, ne } from 'drizzle-orm'
import { theme } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { publicVersion } from '../../../../catalogue/server/utils/publicCache'

/**
 * GET /api/themes — public (#25). The bookable and interest-list themes with
 * their look tokens and a line of wording, for the home page, the theme
 * picker and the System preview. Hidden themes are never returned. Platform
 * content only: nothing here belongs to a tenant or a guest (D24, D27).
 * Cached for five minutes; seeds refresh the rows after each migration.
 */
export default defineCachedEventHandler(async () => {
  const rows = await getAdminDB()
    .select({
      slug: theme.slug,
      name: theme.name,
      status: theme.status,
      sortOrder: theme.sortOrder,
      bookingMode: theme.bookingMode,
      tokens: theme.tokens,
      content: theme.content
    })
    .from(theme)
    .where(ne(theme.status, 'hidden'))
    .orderBy(asc(theme.sortOrder), asc(theme.name))

  return rows.map(({ content, tokens, ...t }) => ({
    ...t,
    tokens: safeTokens(tokens),
    tagline: typeof content?.tagline === 'string' ? content.tagline : null,
    summary: typeof content?.summary === 'string' ? content.summary : null
  }))
}, { name: 'themes-list', maxAge: 300, swr: true, getKey: publicVersion })
