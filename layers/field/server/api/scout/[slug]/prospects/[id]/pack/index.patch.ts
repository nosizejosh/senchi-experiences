import { z } from '../../../../../../../../shared/app/utils/zod'
import { routeId } from '../../../../../../../../catalogue/server/utils/hostCatalogue'
import { changePack } from '../../../../../../utils/packs'
import { requireScout } from '../../../../../../utils/scoutAccess'

/** PATCH /api/scout/:slug/prospects/:id/pack — some answers of the pack (#1103, D444), as a prospect's own are changed: `was` is what the phone showed. There is no answer for payout details */
const some = z.object({
  kind: z.string().max(20).nullable(), bookingMode: z.string().max(20).nullable(), outing: z.string().max(20).nullable(),
  rates: z.array(z.object({ label: z.string().max(200), pesewas: z.number(), basis: z.string().max(20) }).strict()).max(50), included: z.array(z.string().max(1000)).max(100),
  days: z.array(z.number()).max(20), places: z.number().nullable(), noticeHours: z.number().nullable(), meeting: z.object({ lat: z.number(), lng: z.number() }).strict().nullable(), meetingNote: z.string().max(1000).nullable(), words: z.string().max(5000).nullable()
}).partial().strict()
const body = z.object({ change: some, was: some }).strict()
export default defineEventHandler(async (event) => {
  const { user, org } = await requireScout(event, 'update')
  const id = routeId(event)
  const input = body.safeParse(await readBody(event).catch(() => null))
  if (!input.success) throw createError({ statusCode: 400, statusMessage: 'Something is missing. Check it and try again.' })
  return await changePack({ orgId: org.id, userId: user.id }, id, input.data.change, input.data.was)
})
