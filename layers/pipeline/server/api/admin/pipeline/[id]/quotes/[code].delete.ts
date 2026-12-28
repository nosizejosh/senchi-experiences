import { requireSysAdmin } from '../../../../../../../payments/server/utils/requireSysAdmin'
import { routeId } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { pipelineFail, unlinkQuote } from '../../../../../utils/leads'

/** DELETE /api/admin/pipeline/:id/quotes/:code — takes a quote off its lead (#1095, D440); the booking is untouched. Sys-admins */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  try {
    return await unlinkQuote(routeId(event), String(getRouterParam(event, 'code') ?? '').toUpperCase(), me.id)
  }
  catch (err) {
    pipelineFail(err)
  }
})
