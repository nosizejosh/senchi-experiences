import type { H3Event } from 'h3'
import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { requireOrgAccess } from '~~/server/utils/orgKinds'
import { requireHostAccess } from '../../../catalogue/server/utils/hostCatalogue'

/**
 * Whose payout list a request is about. A host's, for its members, as
 * `requireHostAccess()` has it; or the platform organisation's own, where
 * scouts are paid (#1107, D503), for sys-admins alone. Anyone else gets the
 * answer the platform has always given: it isn't a host.
 * `scouts`: whether they may see what scouts earn, on any list.
 */
export async function requirePayoutAccess(event: H3Event, opts: { write?: boolean } = {}) {
  const access = await requireOrgAccess(event, getRouterParam(event, 'slug') ?? '')
  const scouts = isSystemAdmin((access.user as { role?: string | null }).role)
  if (access.org.isPlatform && !access.org.isHost && scouts) return { ...access, canEdit: true, scouts }
  return { ...await requireHostAccess(event, opts), scouts }
}
