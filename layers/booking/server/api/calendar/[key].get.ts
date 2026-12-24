import { and, eq } from 'drizzle-orm'
import { channelFeed } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { calendarFor } from '../../utils/channelSync'
import { readCalendarKey } from '../../utils/channelLink'

/**
 * GET /api/calendar/:feed.:version.:signature.ics — public with its own
 * signed link (#65, D316): a stay's taken nights, for the one channel it was
 * made for. Dates only: no guest, code, price or reason. A wrong, replaced
 * or removed link answers 404. Opened in a browser it shows the same and
 * notes nothing: only the channel's own reads tell our echoes from its nights.
 */
export default defineEventHandler(async (event) => {
  setHeader(event, 'x-robots-tag', 'noindex, nofollow')
  const notFound = () => createError({ statusCode: 404, statusMessage: 'Calendar not found' })
  if (!allowRequest(`calendar:${clientIp(event)}`, 120, 60_000)) throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  const key = readCalendarKey(String(getRouterParam(event, 'key') ?? ''))
  if (!key) throw notFound()
  const [feed] = await getAdminDB().select().from(channelFeed).where(and(eq(channelFeed.id, key.feedId), eq(channelFeed.linkVersion, key.version))).limit(1)
  if (!feed) throw notFound()
  const base = String(useRuntimeConfig().public.baseURL || process.env.NUXT_APP_URL || '')
  // A person looking at the link isn't the channel reading it. Browsers say `navigate` for every page they open; Accept can't tell, since Java's own client asks for HTML too
  const look = getHeader(event, 'sec-fetch-mode') === 'navigate'
  const body = await calendarFor(feed, URL.canParse(base) ? new URL(base).hostname : 'senchi', look)
  setHeader(event, 'content-type', 'text/calendar; charset=utf-8')
  setHeader(event, 'cache-control', 'private, no-store')
  return body
})
