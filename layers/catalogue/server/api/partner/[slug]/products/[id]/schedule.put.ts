import { z } from 'zod'
import { PARTNER_RULES_MAX } from '../../../../../../shared/utils/partnerSchedule'

const body = z.object({
  version: z.string().max(64),
  rules: z.array(z.object({
    id: z.uuid().nullable(),
    days: z.array(z.number().int().min(0).max(6)).max(7),
    times: z.array(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)).max(12)
  })).max(PARTNER_RULES_MAX)
})

/** PUT /api/partner/:slug/products/:id/schedule — the partner's own days and start times, live at once and the host told (#745, D325); bookings already made stay. Its owners and admins, where the host lets partners change them (403) */
export default defineEventHandler(async (event) => {
  const { org, user } = await requireListingAccess(event, { write: true })
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Check the days and times, and write times like 09:30' })
  return { canEdit: true, ...await savePartnerRules(org, routeId(event), parsed.data, user.id) }
})
