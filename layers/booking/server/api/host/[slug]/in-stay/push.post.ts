import { and, eq, isNull } from 'drizzle-orm'
import { z } from '../../../../../../shared/app/utils/zod'
import { hostPush } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { pushEndpointAllowed, pushSettings, sameSite, validPhoneKey } from '~~/server/utils/push'
import { requireHostAccess } from '../../../../../../catalogue/server/utils/hostCatalogue'

const body = z.object({ endpoint: z.string().max(1000), keys: z.object({ p256dh: z.string().regex(/^[A-Za-z0-9_-]{80,100}=*$/), auth: z.string().regex(/^[A-Za-z0-9_-]{16,32}=*$/) }) })

/**
 * POST /api/host/:slug/in-stay/push — the host's members, or a sys-admin
 * (#66, D312): this phone is told of new orders. The same guards as the
 * guest's reminders (D149): this site's page, a known push service over
 * https (our server sends to it, so no other address is taken) and a real key.
 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event)
  if (!sameSite(getHeader(event, 'origin'), geoSite(event).origin, getRequestHost(event, { xForwardedHost: true })) || getHeader(event, 'sec-fetch-site') === 'cross-site') throw createError({ statusCode: 403, statusMessage: 'Turn this on from the host app.' })
  if (pushSettings().missing.length) throw createError({ statusCode: 503, statusMessage: 'Notifications aren\'t set up yet.' })
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success || !pushEndpointAllowed(parsed.data.endpoint) || !validPhoneKey(parsed.data.keys.p256dh)) throw createError({ statusCode: 400, statusMessage: 'This browser\'s notifications can\'t be used.' })
  const { endpoint, keys } = parsed.data
  const set = { userId: access.user.id, p256dh: keys.p256dh, auth: keys.auth }
  await getAdminDB().insert(hostPush).values({ organizationId: access.org.id, endpoint, ...set }).onConflictDoUpdate({ target: [hostPush.organizationId, hostPush.endpoint], targetWhere: isNull(hostPush.endedAt), set, setWhere: and(eq(hostPush.organizationId, access.org.id)) })
  return { on: true }
})
