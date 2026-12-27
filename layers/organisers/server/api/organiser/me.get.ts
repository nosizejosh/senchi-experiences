import { getAuthSession } from '~~/server/utils/auth'
import { isTenantSignupEnabled } from '~~/server/utils/tenantSignup'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { ORGANISER_RULES } from '../../../shared/utils/organiserRules'
import { organiserOf, organiserView } from '../../utils/organiserData'
import { organiserTrips } from '../../utils/openTrips'

/**
 * GET /api/organiser/me — what /organise shows whoever is asking (#892,
 * D415): whether organisers are on, whether they're signed in, and their own
 * page and trips. Never anyone else's.
 */
export default defineEventHandler(async (event) => {
  setHeader(event, 'cache-control', 'private, no-store')
  const session = await getAuthSession(event)
  const user = session?.user as { id: string } | undefined
  const { open, groupMax } = await rulesNow(ORGANISER_RULES)
  const on = open === 'on'
  if (!user) return { on, signedIn: false, canStart: isTenantSignupEnabled(), groupMax, page: null, name: null, trips: [] }
  const { mine, blank } = await organiserOf(user.id)
  // Switched off, someone who applied or was approved still sees where they stand
  return { on, signedIn: true, canStart: isTenantSignupEnabled() || !!blank, groupMax, page: mine ? organiserView(mine) : null, name: mine?.name ?? blank?.name ?? null, trips: mine?.status === 'approved' ? await organiserTrips(mine, true) : [] }
})
