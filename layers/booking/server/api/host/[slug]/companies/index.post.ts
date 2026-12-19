import { requireHostAccess } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { saveAccount } from '../../../../utils/corporate'
import { corporateFail, companyBody } from '../../../../utils/corporateRoute'

/**
 * POST /api/host/:slug/companies — adds a company (#63, D223): owners and
 * admins of the host, or a sys-admin. Body: { name, address?, tin?,
 * billingEmail?, notes? }. 422 with the problem in words; 409 when the
 * host already has a company of that name.
 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event, { write: true })
  const parsed = companyBody.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Give the company\'s name, and if you like its address, TIN, billing email and notes.' })
  try {
    return await saveAccount(access.org.id, null, parsed.data, access.user.id)
  }
  catch (err) {
    corporateFail(err)
  }
})
