import type { H3Event } from 'h3'
import { requireOrgAccess } from '~~/server/utils/orgKinds'
import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'

/**
 * Catalogue admin guard (#28). The organisation comes from the URL
 * (/api/host/<slug>/…), never from the request body. It must be a host.
 * Owners and admins edit; members read; a sys-admin may do both (D24).
 */
export async function requireHostAccess(event: H3Event, opts: { write?: boolean } = {}) {
  const slug = getRouterParam(event, 'slug') ?? ''
  const access = await requireOrgAccess(event, slug)
  if (!access.org.isHost) throw createError({ statusCode: 404, statusMessage: 'Not a host organisation' })
  const canEdit = isSystemAdmin(access.user.role) || access.role === 'owner' || access.role === 'admin'
  if (opts.write && !canEdit) throw createError({ statusCode: 403, statusMessage: 'Only owners and admins can change the catalogue' })
  return { ...access, canEdit }
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function routeId(event: H3Event, name = 'id'): string {
  const id = getRouterParam(event, name) ?? ''
  if (!UUID.test(id)) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  return id
}
