import { eq } from 'drizzle-orm'
import { z } from '../../../../../shared/app/utils/zod'
import { affiliate, organization } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { requireTwoStep } from '../../../utils/twoStep'
import { tidyPayeeTin } from '../../../../shared/utils/withheld'

const body = z.object({ kind: z.enum(['partner', 'affiliate']), id: z.string().uuid(), tin: z.string().max(40).nullable() })

/**
 * PUT /api/admin/payees/tin — a payee's TIN or Ghana Card PIN for 82Brands'
 * withholding tax return (#606, D257): a partner organisation's, or an
 * affiliate's that is a person (one that is a partner organisation uses the
 * organisation's). A sys-admin with two-step sign-in. Body: { kind, id, tin |
 * null }. A Ghana Card PIN is a person's ID number: never logged, and the
 * audit says only that it was set or cleared.
 */
export default defineEventHandler(async (event) => {
  const user = await requireSysAdmin(event)
  await requireTwoStep(user.id, 'change a payee\'s TIN')
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Give the payee and its TIN, or null to clear it.' })
  const { kind, id } = parsed.data
  const tin = parsed.data.tin == null || !parsed.data.tin.trim() ? null : tidyPayeeTin(parsed.data.tin)
  if (parsed.data.tin?.trim() && !tin) throw createError({ statusCode: 422, statusMessage: 'A TIN is a capital letter and 10 digits (C0012345678); a Ghana Card PIN looks like GHA-123456789-0.' })
  const db = getAdminDB()
  if (kind === 'partner') {
    const [o] = await db.select({ isPartner: organization.isPartner }).from(organization).where(eq(organization.id, id)).limit(1)
    if (!o?.isPartner) throw createError({ statusCode: 404, statusMessage: 'Partner not found' })
    await db.update(organization).set({ taxId: tin }).where(eq(organization.id, id))
  }
  else {
    const [a] = await db.select({ partner: affiliate.partnerOrganizationId }).from(affiliate).where(eq(affiliate.id, id)).limit(1)
    if (!a) throw createError({ statusCode: 404, statusMessage: 'Affiliate not found' })
    if (a.partner) throw createError({ statusCode: 409, statusMessage: 'This affiliate is a partner organisation: set the organisation\'s TIN instead.' })
    await db.update(affiliate).set({ taxId: tin }).where(eq(affiliate.id, id))
  }
  await logAuditEvent({ userId: user.id, category: 'payment', action: tin ? 'payee.tin_set' : 'payee.tin_cleared', targetType: kind === 'partner' ? 'organization' : 'affiliate', targetId: id, details: JSON.stringify({ kind }) })
  return { tin }
})
