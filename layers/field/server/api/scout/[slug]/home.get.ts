import { rulesNow } from '~~/server/utils/ruleSettings'
import { partsFor } from '../../../../../manual/server/lib/manualDoc'
import { loadManual } from '../../../../../manual/server/utils/manualStore'
import { PACK_RULES } from '../../../../shared/utils/packRules'
import { SCOUT_RULES } from '../../../../shared/utils/scoutRules'
import { atlasCategories } from '../../../utils/atlas'
import { startersOf, startersTag } from '../../../utils/basePlaces'
import { areasOf, prospectsOf } from '../../../utils/prospects'
import { requireScout } from '../../../utils/scoutAccess'

/** GET /api/scout/:slug/home — a scout's own areas and prospects, with their visits, packs and photos, the kinds there are and the rules the phone checks by (#1102, #1103, D441), the places in those areas nobody has checked yet (#1306), and their own part of the manual, so Help opens with no signal (#1196). Never another scout's, nor how many there are */
export default defineEventHandler(async (event) => {
  const { user, org } = await requireScout(event)
  const me = { orgId: org.id, userId: user.id }
  const [areas, prospects, rules, pack, categories, manual] = await Promise.all([areasOf(me), prospectsOf(me), rulesNow(SCOUT_RULES), rulesNow(PACK_RULES), atlasCategories(), loadManual().catch(() => null)])
  const near = await startersOf(me, areas)
  const tag = startersTag(near)
  // The phone says which list it has: the same one isn't sent again each minute
  const starters = getHeader(event, 'x-starters') === tag ? { tag } : { tag, ...near }
  return { user: user.id, at: new Date().toISOString(), areas, prospects, edgeMetres: rules.edgeMetres, duplicateMetres: rules.duplicateMetres, pack, categories, starters, help: manual ? partsFor(manual.pages, 'scout') : '' }
})
