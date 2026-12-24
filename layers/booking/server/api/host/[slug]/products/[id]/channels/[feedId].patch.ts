import { z } from 'zod'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { requireHostAccess, routeId } from '../../../../../../../../catalogue/server/utils/hostCatalogue'
import { changeChannel, hostStay } from '../../../../../../utils/hostChannels'
import { BookingError } from '../../../../../../utils/submitBooking'

const body = z.object({ importUrl: z.string().trim().min(1).max(2000).optional(), closedCounts: z.boolean().optional(), newLink: z.literal(true).optional(), read: z.literal(true).optional() })

/** PATCH /api/host/:slug/products/:id/channels/:feedId — reads it now, changes its link, gives the channel a new link of ours, or stops counting its closed dates (#65, D323). Owners and admins */
export default defineEventHandler(async (event) => {
  const { org, user } = await requireHostAccess(event, { write: true })
  const stay = await hostStay(org.id, routeId(event))
  if (!stay) throw createError({ statusCode: 404, statusMessage: 'Product not found' })
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success || !Object.keys(b.data).length) throw createError({ statusCode: 400, statusMessage: 'Nothing to change' })
  try {
    const feed = await changeChannel(org.id, stay.id, routeId(event, 'feedId'), b.data)
    const { read, importUrl, ...rest } = b.data
    const what = { ...rest, ...(importUrl ? { link: 'changed' } : {}) }
    if (Object.keys(what).length) await logAuditEvent({ userId: user.id, category: 'catalogue', action: 'channel.changed', targetType: 'product', targetId: stay.id, status: 'success', details: JSON.stringify({ host: org.slug, stay: stay.slug, channel: feed.channel, ...what }) })
    await clearPublicCaches()
    return { ok: true }
  }
  catch (err) {
    if (err instanceof BookingError) throw createError({ statusCode: err.statusCode, statusMessage: err.message })
    throw err
  }
})
