import type { H3Event } from 'h3'
import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { requireHostAccess } from '../../../catalogue/server/utils/hostCatalogue'
import { requireTwoStep } from '../../../booking/server/utils/twoStep'
import { BRAND_INVOICE_RE } from '../../shared/utils/hostBrand'

/**
 * The guard for what only 82Brands does to a host's brand add-on: the switch,
 * the invoices and marking one paid (D284). The host must exist, the user
 * must be a sys-admin, and have two-step sign-in on.
 */
export async function requireBrandBilling(event: H3Event, what: string) {
  const access = await requireHostAccess(event, { write: true })
  if (!isSystemAdmin(access.user.role)) throw createError({ statusCode: 403, statusMessage: `Only 82Brands can ${what}: ask a sys-admin.` })
  await requireTwoStep(access.user.id, what)
  return access
}

export function brandInvoiceParam(event: H3Event): string {
  const number = String(getRouterParam(event, 'number') ?? '').toUpperCase()
  if (!BRAND_INVOICE_RE.test(number)) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  return number
}
