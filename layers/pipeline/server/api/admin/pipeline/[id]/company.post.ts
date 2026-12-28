import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { routeId, UUID } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { z } from '../../../../../../shared/app/utils/zod'
import { companyBody } from '../../../../../../booking/server/utils/corporateRoute'
import { pipelineFail, winAsCompany } from '../../../../utils/leads'

const body = z.object({
  host: z.string().min(1).max(100),
  /** One the host already has, else the new one's details */
  accountId: z.string().regex(UUID).toLowerCase().optional(),
  company: companyBody.pick({ name: true, address: true, tin: true, billingEmail: true, notes: true }).optional()
}).refine(b => !!b.accountId !== !!b.company, 'one or the other')

/**
 * POST /api/admin/pipeline/:id/company — { host, company } or { host,
 * accountId }: the lead is won and becomes a Company of that host (#1095,
 * D223, D439). 409 with the company's id when the host already has one of
 * that name. Its rate card is POST /api/host/:slug/companies/:id/cards, with
 * that route's own checks (D380). Sys-admins.
 */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  const id = routeId(event)
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Choose the host it buys from, and give the company\'s name or one the host already has.' })
  try {
    return await winAsCompany(id, parsed.data, me.id)
  }
  catch (err) {
    pipelineFail(err)
  }
})
