import type { H3Event } from 'h3'
import { requireOrgAccess } from '~~/server/utils/orgKinds'
import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { ruleGroupOf } from '~~/server/utils/ruleGroups'
import { requireTwoStep } from './twoStep'

/**
 * A host's own business rules (#658, D267, D271): `/api/host/:slug/rules/:group`
 * for a group that is a host rule (`hostOwned`). The organisation comes from
 * the address and must be a host. Its members read them; its owner (or a
 * sys-admin) changes them, with two-step sign-in. A group that is 82Brands' to
 * set for each host (`platformOnly`, #730) only a sys-admin changes. Any other
 * group is 404.
 */
export async function hostRulesAccess(event: H3Event, opts: { write?: boolean } = {}) {
  const access = await requireOrgAccess(event, getRouterParam(event, 'slug') ?? '')
  if (!access.org.isHost) throw createError({ statusCode: 404, statusMessage: 'Not a host organisation' })
  const g = ruleGroupOf(getRouterParam(event, 'group'))
  if (!g.hostOwned) throw createError({ statusCode: 404, statusMessage: 'No such rules' })
  const canEdit = isSystemAdmin(access.user.role) || (access.role === 'owner' && !g.platformOnly)
  if (opts.write) {
    if (!canEdit) throw createError({ statusCode: 403, statusMessage: g.platformOnly ? 'Only 82Brands can change these' : 'Only the owner can change these rules' })
    await requireTwoStep(access.user.id, 'change these rules')
  }
  return { ...access, g, canEdit }
}
