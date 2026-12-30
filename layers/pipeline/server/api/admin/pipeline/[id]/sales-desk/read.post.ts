import { requireSysAdmin } from '../../../../../../../payments/server/utils/requireSysAdmin'
import { routeId } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { z } from '../../../../../../../shared/app/utils/zod'
import { SALES_PAGES } from '../../../../../../shared/utils/salesDesk'
import { pipelineFail } from '../../../../../utils/leads'
import { readPages } from '../../../../../utils/salesDesk'

/** Twice what is read: over it a body no form sends, under it `pagesProblem()` says what is wrong in words */
const body = z.object({ pages: z.array(z.object({ url: z.string().max(SALES_PAGES.urlChars * 2), text: z.string().max(SALES_PAGES.maxChars * 2) })).max(SALES_PAGES.most * 2) })

/** POST /api/admin/pipeline/:id/sales-desk/read — { pages: [{ url, text }] }: reads pages a person pasted into the lead's research card (#1096, D471). The address is only kept as each fact's source: the server never opens it. Sys-admins */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  const id = routeId(event)
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: `Send up to ${SALES_PAGES.most} pages, each with its address and its words.` })
  try {
    return await readPages(id, b.data.pages, me.id)
  }
  catch (err) {
    pipelineFail(err)
  }
})
