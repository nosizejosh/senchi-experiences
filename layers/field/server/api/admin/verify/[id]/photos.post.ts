import { z } from '../../../../../../shared/app/utils/zod'
import { routeId } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { photoChoices } from '../../../../utils/verifyBody'
import { putPhotos } from '../../../../utils/verifyPhotos'

/** POST /api/admin/verify/:id/photos — the pack's own photos on the draft product it became, each with what it shows (#1266, D490): how many went on, and why any didn't */
const body = z.object({ photos: photoChoices }).strict()
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  const input = body.safeParse(await readBody(event).catch(() => null))
  if (!input.success) throw createError({ statusCode: 400, statusMessage: 'Choose the photos again. Reload the page if that doesn\'t help.' })
  return await putPhotos(me.id, routeId(event), input.data.photos)
})
