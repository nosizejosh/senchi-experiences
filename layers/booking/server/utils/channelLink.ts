import { createHmac, timingSafeEqual } from 'node:crypto'

/**
 * The link a channel reads our calendar at (#65, D316): the feed, its link's
 * version and a signature made with a key derived from the Better-Auth
 * secret, so nothing secret is stored. A new version ends the old link. It
 * shows which nights are taken and nothing else.
 */
function key(): Buffer {
  const secret = String(useRuntimeConfig().betterAuthSecret || process.env.NUXT_BETTER_AUTH_SECRET || '')
  if (!secret) throw createError({ statusCode: 503, statusMessage: 'Calendar links are not configured' })
  return createHmac('sha256', secret).update('senchi-channel-calendar-v1').digest()
}
const sign = (feedId: string, version: number) => createHmac('sha256', key()).update(`calendar:${feedId}:${version}`).digest('base64url').slice(0, 32)

export const calendarPath = (feedId: string, version: number) => `/api/calendar/${feedId}.${version}.${sign(feedId, version)}.ics`

/** The feed and version a link names, when its signature is ours; whether the version is still the one in use is the caller's to check */
export function readCalendarKey(raw: string): { feedId: string, version: number } | null {
  const m = /^([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.(\d{1,6})\.([\w-]{32})\.ics$/.exec(raw)
  if (!m) return null
  const want = Buffer.from(sign(m[1]!, Number(m[2])))
  const got = Buffer.from(m[3]!)
  return want.length === got.length && timingSafeEqual(want, got) ? { feedId: m[1]!, version: Number(m[2]) } : null
}
