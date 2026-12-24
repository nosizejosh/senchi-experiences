import { z } from '../../../../../../../shared/app/utils/zod'
import { requireHostAccess, routeId } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { inStaySetup, setUnit } from '../../../../../utils/inStayHost'
import { said } from '../../../../../utils/inStayRoute'

const body = z.object({ active: z.boolean(), label: z.string().trim().min(1).max(12) }).strict()

/** PUT /api/host/:slug/in-stay/units/:product — owners and admins (#66, D284): a flat's card on or off, and what it's called */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event, { write: true })
  const id = routeId(event, 'product')
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Give the flat a short name, up to 12 characters.' })
  await said(() => setUnit(access.org.id, id, parsed.data, access.user.id))
  return await inStaySetup(access.org.id)
})
