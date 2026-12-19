import { z } from '../../../../../../../shared/app/utils/zod'
import { requireHostAccess, routeId } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { requireTwoStep } from '../../../../../utils/twoStep'
import { reverseTransfer, mustBeHosts } from '../../../../../utils/credit'
import { corporateFail } from '../../../../../utils/corporateRoute'

const body = z.object({ reason: z.string().max(400) })

/**
 * POST /api/host/:slug/transfers/:id/reverse — reverses a bank transfer
 * recorded by mistake (#583, D254): a sys-admin with two-step sign-in, with
 * the reason. It's kept, marked reversed, and stops counting; a booking it
 * had paid goes back to confirmed.
 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event, { write: true })
  const id = routeId(event)
  await mustBeHosts(access.org.id, { transfer: id })
  if (!isSystemAdmin(access.user.role)) throw createError({ statusCode: 403, statusMessage: 'Only 82Brands reverses bank transfers: ask a sys-admin.' })
  await requireTwoStep(access.user.id, 'reverse a bank transfer')
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Say why it is reversed.' })
  try {
    return await reverseTransfer(access.org.id, id, parsed.data.reason, access.user.id)
  }
  catch (err) {
    corporateFail(err)
  }
})
