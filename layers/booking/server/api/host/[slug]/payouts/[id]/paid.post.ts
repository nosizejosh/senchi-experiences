import { z } from '../../../../../../../shared/app/utils/zod'
import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { routeId } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { requirePayoutAccess } from '../../../../../utils/payoutAccess'
import { markPaid, oneOf, PayoutError } from '../../../../../utils/payoutList'
import { requireTwoStep } from '../../../../../utils/twoStep'

const body = z.object({
  /** The mobile-money transaction reference from the send */
  reference: z.string().trim().regex(/^[A-Za-z0-9._-]{4,40}$/),
  /** The amount the list showed; 409 if it changed */
  expectPesewas: z.number().int().positive()
})

/**
 * POST /api/host/:slug/payouts/:id/paid — marks a payout paid by hand with
 * its mobile-money reference (#46, PRD Payouts). The host's owners and
 * admins, or a sys-admin, with two-step sign-in (D61); an affiliate's payout
 * and a scout's only a sys-admin (82Brands pays both, D171, D228, D503), and
 * the host's own only a sys-admin: 82Brands pays it, and nobody marks
 * themselves paid (#730, D328). Audited.
 */
export default defineEventHandler(async (event) => {
  const access = await requirePayoutAccess(event, { write: true })
  const id = routeId(event)
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Give the mobile-money reference (4 to 40 letters, digits, dots, dashes) and the amount you were shown' })
  try {
    // Another host's payout is 404 before anything else is said about it
    const p = await oneOf(access.org.id, id)
    if (p.affiliateId && !isSystemAdmin(access.user.role)) throw new PayoutError(403, 'Affiliates and scouts are paid by 82Brands: a sys-admin marks this one paid.')
    if (p.partnerOrganizationId === p.organizationId && !isSystemAdmin(access.user.role)) throw new PayoutError(403, '82Brands pays you for your own stops, so only 82Brands marks this one paid.')
    await requireTwoStep(access.user.id, 'mark a payout paid')
    return await markPaid(access.org.id, id, { ...b.data, by: access.user.id })
  }
  catch (err) {
    if (err instanceof PayoutError) throw createError({ statusCode: err.statusCode, statusMessage: err.message })
    throw err
  }
})
