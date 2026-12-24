import { z } from 'zod'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { requireHostAccess, routeId } from '../../../../../../../../catalogue/server/utils/hostCatalogue'
import { CHANNELS } from '../../../../../../../shared/utils/channels'
import { addChannel, hostStay } from '../../../../../../utils/hostChannels'
import { BookingError } from '../../../../../../utils/submitBooking'

const body = z.object({ channel: z.enum(CHANNELS), name: z.string().trim().max(60).nullish(), importUrl: z.string().trim().min(1).max(2000), closedCounts: z.boolean().default(true) })

/** POST /api/host/:slug/products/:id/channels — connects a channel by its calendar link and reads it once (#65, D323). Owners and admins; the link is kept on the server and audited by its site only */
export default defineEventHandler(async (event) => {
  const { org, user } = await requireHostAccess(event, { write: true })
  const stay = await hostStay(org.id, routeId(event))
  if (!stay) throw createError({ statusCode: 404, statusMessage: 'Product not found' })
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Choose the channel and paste its calendar link' })
  try {
    const id = await addChannel(org.id, stay, b.data)
    await logAuditEvent({ userId: user.id, category: 'catalogue', action: 'channel.added', targetType: 'product', targetId: stay.id, status: 'success', details: JSON.stringify({ host: org.slug, stay: stay.slug, channel: b.data.channel }) })
    await clearPublicCaches()
    return { id }
  }
  catch (err) {
    if (err instanceof BookingError) throw createError({ statusCode: err.statusCode, statusMessage: err.message })
    throw err
  }
})
