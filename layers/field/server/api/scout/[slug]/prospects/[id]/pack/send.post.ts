import { z } from '../../../../../../../../shared/app/utils/zod'
import { routeId } from '../../../../../../../../catalogue/server/utils/hostCatalogue'
import { sendPack } from '../../../../../../utils/packs'
import { requireScout } from '../../../../../../utils/scoutAccess'

/**
 * POST /api/scout/:slug/prospects/:id/pack/send — sends a pack that has
 * everything; 422 `incomplete` with what is `missing` (#1103, D444). Sent twice
 * is sent once. `seen`: the last time we sent it back that the scout had read.
 * We sent it back since: 409 `returned`, so a phone that tries again after a
 * lost answer never puts it in the queue unread (#1106). A phone from before
 * that says nothing, and is taken at its word
 */
const body = z.object({ seen: z.uuid().nullable() }).strict()
export default defineEventHandler(async (event) => {
  const { user, org } = await requireScout(event, 'update')
  const given = await readBody(event).catch(() => null)
  const input = given ? body.safeParse(given) : null
  if (input && !input.success) throw createError({ statusCode: 400, statusMessage: 'That can\'t be read. Reload the page and try again.' })
  return await sendPack({ orgId: org.id, userId: user.id }, routeId(event), input?.data.seen)
})
