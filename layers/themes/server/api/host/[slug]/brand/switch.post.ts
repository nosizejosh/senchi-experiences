import { z } from '../../../../../../shared/app/utils/zod'
import { corporateFail } from '../../../../../../booking/server/utils/corporateRoute'
import { switchBrand } from '../../../../utils/hostBrand'
import { requireBrandBilling } from '../../../../utils/hostBrandRoute'

const body = z.object({ on: z.boolean(), reason: z.string().max(400) })

/** POST /api/host/:slug/brand/switch — a sys-admin with two-step sign-in switches the add-on on or off, with a reason (#142, D284) */
export default defineEventHandler(async (event) => {
  const access = await requireBrandBilling(event, 'switch a host\'s brand on or off')
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Say on or off, and why.' })
  try {
    return await switchBrand(access.org.id, parsed.data.on, parsed.data.reason, access.user.id)
  }
  catch (err) {
    corporateFail(err)
  }
})
