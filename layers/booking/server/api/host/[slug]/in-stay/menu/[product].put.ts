import { z } from '../../../../../../../shared/app/utils/zod'
import { requireHostAccess, routeId } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { inStaySetup, setOnMenu } from '../../../../../utils/inStayHost'
import { said } from '../../../../../utils/inStayRoute'

const body = z.object({ inStay: z.enum(['no', 'also', 'only']) }).strict()

/** PUT /api/host/:slug/in-stay/menu/:product — owners and admins (#66, D284): a published thing on the in-stay menu, or off it */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event, { write: true })
  const id = routeId(event, 'product')
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Choose where it sells.' })
  await said(() => setOnMenu(access.org.id, id, parsed.data.inStay, access.user.id))
  return await inStaySetup(access.org.id)
})
