import { z } from '../../../../../../../../shared/app/utils/zod'
import { routeId } from '../../../../../../../../catalogue/server/utils/hostCatalogue'
import { requireSysAdmin } from '../../../../../../../../payments/server/utils/requireSysAdmin'
import { PACK_PAPER_KEYS } from '../../../../../../../shared/utils/packReadingPapers'
import { confirmPaper } from '../../../../../../utils/packReadingPapers'

/** PUT /api/admin/verify/:id/papers/:photoId — what a person says a paper is and the last day it is good for, having looked at its photo (#1104, D489). The only way either is written down. `seen`: when what the page showed was confirmed, so nobody's yes is written over unseen */
const body = z.object({ paper: z.enum(PACK_PAPER_KEYS), expiresOn: z.string().max(10).nullable(), seen: z.iso.datetime().nullable() }).strict()
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  const input = body.safeParse(await readBody(event).catch(() => null))
  if (!input.success) throw createError({ statusCode: 400, statusMessage: 'Choose what it is, and its last day or that it shows none.' })
  const { seen, ...said } = input.data
  return await confirmPaper(me.id, routeId(event), routeId(event, 'photoId'), said, seen)
})
