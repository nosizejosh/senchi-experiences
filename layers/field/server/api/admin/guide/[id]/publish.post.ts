import { z } from '../../../../../../shared/app/utils/zod'
import { requireMoneyAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { routeId } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { publishGuide } from '../../../../utils/guide'

/** POST /api/admin/guide/:id/publish — puts a place on the guide, with the words as they were read (#1128, D514). A one-way door (D88): a sys-admin with two-step sign-in, a confirm, and a yes on file from whoever may give it */
const body = z.object({ confirm: z.literal(true), seal: z.string().max(40) }).strict()
export default defineEventHandler(async (event) => {
  const me = await requireMoneyAdmin(event)
  const input = body.safeParse(await readBody(event).catch(() => null))
  if (!input.success) throw createError({ statusCode: 400, statusMessage: 'Read the words, then confirm.' })
  return await publishGuide(me.id, routeId(event), input.data.seal)
})
