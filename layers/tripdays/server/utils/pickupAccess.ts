import type { H3Event } from 'h3'
import { requireOrgAccess } from '~~/server/utils/orgKinds'

/**
 * Whose pick-ups a business says the driver of (#1112): a partner its own, a
 * host its own and those of a partner with no login here. The business comes
 * from the address; its members read, its owners and admins write. A sys-admin
 * who isn't one of them reads, and says who drives from the board.
 */
export async function requirePickupAccess(event: H3Event, opts: { write?: boolean } = {}) {
  const access = await requireOrgAccess(event, getRouterParam(event, 'slug') ?? '')
  if (!access.org.isPartner && !access.org.isHost) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const canEdit = access.role === 'owner' || access.role === 'admin'
  if (opts.write && !canEdit) throw createError({ statusCode: 403, statusMessage: 'Only an owner or admin can say who is driving' })
  return { ...access, canEdit }
}
