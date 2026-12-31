import { requireTwoStep } from '../../../../../../booking/server/utils/twoStep'
import { routeId } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { allowRequest } from '~~/server/utils/rateLimit'
import { sendCopy } from '../../../../utils/agreementOffice'

/** POST /api/admin/agreements/:id/copy — texts the partner their copy again, to the number they signed with (#1105, D506). Sys-admins with two-step sign-in; three an hour for one agreement */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  await requireTwoStep(me.id, 'message a partner')
  const id = routeId(event)
  if (!allowRequest(`agreement-copy-again:${id}`, 3, 3_600_000)) throw createError({ statusCode: 429, statusMessage: 'It went three times this hour. Ring them instead.' })
  setHeader(event, 'cache-control', 'private, no-store')
  return { copy: await sendCopy(me.id, id) }
})
