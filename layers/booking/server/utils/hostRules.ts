import type { H3Event } from 'h3'
import { requireOrgAccess } from '~~/server/utils/orgKinds'
import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { ruleGroupOf } from '~~/server/utils/ruleGroups'
import { requireTwoStep } from './twoStep'

/**
 * A host's own business rules (#658, D267, D271): `/api/host/:slug/rules/:group`
 * for a group that is a host rule (`hostOwned`). The organisation comes from
 * the address and must be a host. Its members read them; its owner (or a
 * sys-admin) changes them, with two-step sign-in. Any other group is 404.
 */
export async function hostRulesAccess(event: H3Event, opts: { write?: boolean } = {}) {
  const access = await requireOrgAccess(event, getRouterParam(event, 'slug') ?? '')
  if (!access.org.isHost) throw createError({ statusCode: 404, statusMessage: 'Not a host organisation' })
  const g = ruleGroupOf(getRouterParam(event, 'group'))
  if (!g.hostOwned) throw createError({ statusCode: 404, statusMessage: 'No such rules' })
  const canEdit = isSystemAdmin(access.user.role) || access.role === 'owner'
  if (opts.write) {
    if (!canEdit) throw createError({ statusCode: 403, statusMessage: 'Only the owner can change these rules' })
    await requireTwoStep(access.user.id, 'change these rules')
  }
  return { ...access, g, canEdit }
}
