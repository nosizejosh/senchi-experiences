import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { requireHostAccess } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { brandInvoicesOf, brandOf } from '../../../../utils/hostBrand'

/** GET /api/host/:slug/brand — the host's brand, whether it is on, and 82Brands' invoices for it (#142, D284) */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event)
  const [row, invoices] = await Promise.all([brandOf(access.org.id), brandInvoicesOf(access.org.id)])
  setHeader(event, 'cache-control', 'private, no-store')
  return {
    host: access.org.name,
    enabled: !!row?.enabled,
    // Billing details, with the email, only for those who can change them
    brand: row && {
      logoUrl: row.logoUrl, accent: row.accent, accentInk: row.accentInk, headingFont: row.headingFont, radius: row.radius,
      ...(access.canEdit ? { billingName: row.billingName, billingAddress: row.billingAddress, billingTin: row.billingTin, billingEmail: row.billingEmail } : {})
    },
    invoices,
    canEdit: access.canEdit,
    canBill: isSystemAdmin(access.user.role)
  }
})
