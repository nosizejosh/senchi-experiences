import { ECDH } from 'node:crypto'
import { and, count, eq, ne } from 'drizzle-orm'
import { groupMember, memoryReminder } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { mayDeliver, messagePolicy } from '~~/server/utils/outbox'
import { pushEndpointAllowed, pushSettings, sameSite } from '~~/server/utils/push'
import { geoSite } from '../../../../../catalogue/server/utils/geoRecords'
import { requireAlbum } from '../../../utils/memoryData'

/** The phone's key must be a real P-256 point, or every push to it would fail */
function validPhoneKey(k: string) {
  try {
    ECDH.convertKey(k.replace(/=+$/, ''), 'prime256v1', 'base64url', 'base64url', 'uncompressed')
    return true
  }
  catch {
    return false
  }
}

/** A member's phones for the album's one note */
export const PHONES_PER_MEMBER = 3

/**
 * POST /api/memories/:code/remind — Remind me on this phone (#133, D211):
 * keeps this browser's push address for one note on the first anniversary
 * of the trip's last day. { subscription }, the album key in
 * `x-memory-key`, only from this site's page, only to a known push service.
 * Whether the member's number is on the outbox's allowlist is read now and
 * kept as a yes or no (D242): their number is gone by the anniversary.
 * Not set up: 503.
 */
export default defineEventHandler(async (event) => {
  const a = await requireAlbum(event, { write: true })
  if (!sameSite(getHeader(event, 'origin'), geoSite(event).origin, getRequestHost(event, { xForwardedHost: true })) || getHeader(event, 'sec-fetch-site') === 'cross-site') {
    throw createError({ statusCode: 403, statusMessage: 'Reminders are turned on from the album.' })
  }
  if (pushSettings().missing.length) throw createError({ statusCode: 503, statusMessage: 'Reminders on this phone aren\'t available yet.' })
  const body = (await readBody(event).catch(() => null)) as { subscription?: { endpoint?: unknown, keys?: { p256dh?: unknown, auth?: unknown } } } | null
  const endpoint = String(body?.subscription?.endpoint ?? '')
  const p256dh = String(body?.subscription?.keys?.p256dh ?? '')
  const auth = String(body?.subscription?.keys?.auth ?? '')
  if (!pushEndpointAllowed(endpoint) || !/^[A-Za-z0-9_-]{80,100}=*$/.test(p256dh) || !/^[A-Za-z0-9_-]{16,32}=*$/.test(auth) || !validPhoneKey(p256dh)) {
    throw createError({ statusCode: 400, statusMessage: 'This browser\'s reminders can\'t be used.' })
  }
  const db = getAdminDB()
  const [mine] = await db.select({ n: count() }).from(memoryReminder).where(and(eq(memoryReminder.memberId, a.me.id), ne(memoryReminder.endpoint, endpoint)))
  if ((mine?.n ?? 0) >= PHONES_PER_MEMBER) throw createError({ statusCode: 409, statusMessage: `The reminder is on for ${PHONES_PER_MEMBER} of your phones already. Turn one off first.` })
  // Read once, now, while the plan still has the number; only a yes or no is kept (D242)
  const [gm] = a.me.groupMemberId ? await db.select({ phone: groupMember.phone }).from(groupMember).where(eq(groupMember.id, a.me.groupMemberId)).limit(1) : []
  const allowlisted = !!gm?.phone && mayDeliver(gm.phone, messagePolicy())
  await db.insert(memoryReminder).values({ groupId: a.group.id, memberId: a.me.id, endpoint, p256dh, auth, allowlisted })
    .onConflictDoUpdate({ target: [memoryReminder.memberId, memoryReminder.endpoint], set: { p256dh, auth, allowlisted } })
  return { on: true }
})
