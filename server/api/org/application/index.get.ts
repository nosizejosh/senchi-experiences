import { z } from 'zod'
import { applicationOf, applicationView } from '../../../utils/orgApplications'
import { FLEET_HOME } from '../../../../layers/catalogue/shared/utils/fleet'
import { FLEET_RULES } from '../../../../layers/catalogue/shared/utils/fleetRules'
import { fleetList } from '../../../../layers/catalogue/server/utils/fleetLists'
import { rulesNow } from '../../../utils/ruleSettings'
import { requireOrgAccess } from '../../../utils/orgKinds'

/**
 * GET /api/org/application?slug= — the organisation's application to sell on
 * the platform (#68, D291), for its members and sys-admins. 404 when it never
 * applied (82Brands added it).
 */
export default defineEventHandler(async (event) => {
  const { slug } = await getValidatedQuery(event, z.object({ slug: z.string().min(1).max(80) }).parse)
  const { org, role } = await requireOrgAccess(event, slug)
  setHeader(event, 'cache-control', 'private, no-store')
  const a = await applicationOf(org.id)
  if (!a) throw createError({ statusCode: 404, statusMessage: 'This organisation has no application' })
  // Whether somebody with cars may choose that kind, and the areas they pick from (#1120)
  const ridesOpen = (await rulesNow(FLEET_RULES)).ownersApply === 'yes'
  return { ...await applicationView(a), canEdit: role === 'owner' || role === 'admin', ridesOpen, areas: ridesOpen ? (await fleetList('areas')).value[FLEET_HOME] ?? null : null }
})
