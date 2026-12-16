import { z } from 'zod'
import { eq } from 'drizzle-orm'
import { organization } from '../../../database/schema'
import { getAdminDB } from '../../../utils/db-admin'
import { createBetterAuth, requireAuth } from '../../../utils/auth'
import { isSystemAdmin } from '../../../utils/isSystemAdmin'
import { logAuditEvent } from '../../../utils/auditLogger'

/**
 * POST /api/admin/organizations — 82Brands creates a host or partner and,
 * optionally, invites its owner by email (D24, D25). The creating sys-admin
 * is made an owner too (Better-Auth requires one) and can leave later.
 */
const bodySchema = z.object({
  name: z.string().trim().min(2).max(100),
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9-]{1,48}$/, 'Lowercase letters, numbers and dashes')
    .refine(s => !['admin', 'api', 'signin', 'signup', 'experiences', 'partners', 'plan', 'checkout', 'booking', 'help', 'near'].includes(s), 'That address is reserved'),
  kind: z.enum(['host', 'partner']),
  ownerEmail: z.email().optional()
})

export default defineEventHandler(async (event) => {
  const user = await requireAuth(event)
  if (!isSystemAdmin(user.role)) throw createError({ statusCode: 403, statusMessage: 'Forbidden' })
  const body = await readValidatedBody(event, bodySchema.parse)
  const db = getAdminDB()

  const [taken] = await db.select({ id: organization.id }).from(organization).where(eq(organization.slug, body.slug)).limit(1)
  if (taken) throw createError({ statusCode: 409, statusMessage: 'Slug taken', message: `The address /admin/${body.slug} is already used` })

  const auth = createBetterAuth()
  const headers = getRequestHeaders(event) as Record<string, string>
  const created: any = await auth.api.createOrganization({
    // keep the sys-admin's current organisation active in the switcher
    body: { name: body.name, slug: body.slug, keepCurrentActiveOrganization: true },
    headers: new Headers(headers)
  })
  const orgId = created?.id
  if (!orgId) throw createError({ statusCode: 500, statusMessage: 'Organisation not created' })

  // How it joined: created by 82Brands, as the kind chosen (D25)
  const now = new Date()
  await db.update(organization).set({
    joinedAs: body.kind,
    joinedVia: 'platform',
    isHost: body.kind === 'host',
    isPartner: body.kind === 'partner',
    hostSince: body.kind === 'host' ? now : null,
    partnerSince: body.kind === 'partner' ? now : null
  }).where(eq(organization.id, orgId))

  let invited = false
  if (body.ownerEmail) {
    await auth.api.createInvitation({
      body: { email: body.ownerEmail, role: 'owner', organizationId: orgId },
      headers: new Headers(headers)
    })
    invited = true
  }

  await logAuditEvent({
    userId: user.id,
    category: 'organization',
    action: 'created_by_platform',
    targetType: 'organization',
    targetId: orgId,
    status: 'success',
    details: JSON.stringify({ kind: body.kind, invitedOwner: invited })
  })
  return { id: orgId, slug: body.slug, kind: body.kind, invited }
})
