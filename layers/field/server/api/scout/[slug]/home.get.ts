import { rulesNow } from '~~/server/utils/ruleSettings'
import { partsFor } from '../../../../../manual/server/lib/manualDoc'
import { loadManual } from '../../../../../manual/server/utils/manualStore'
import { PACK_RULES } from '../../../../shared/utils/packRules'
import { SCOUT_RULES } from '../../../../shared/utils/scoutRules'
import { atlasCategories } from '../../../utils/atlas'
import { guideAsked } from '../../../utils/guide'
import { fieldHome } from '../../../utils/fieldReports'
import { areasOf, prospectsOf } from '../../../utils/prospects'
import { placesToCheck } from '../../../utils/starter'
import { requireScout } from '../../../utils/scoutAccess'

/** GET /api/scout/:slug/home — a scout's own areas and prospects, with their visits, packs and photos, the kinds there are, the starter places to check there and ours (#1306), what they reported and whether they are out (#1108), which of theirs guests are asking for (#1128), and the rules the phone checks by (#1102, #1103, D441), and their own part of the manual, so Help opens with no signal (#1196). Never another scout's, nor how many there are */
export default defineEventHandler(async (event) => {
  const { user, org } = await requireScout(event)
  const me = { orgId: org.id, userId: user.id }
  const [asked, areas, prospects, rules, pack, categories, places, manual, field] = await Promise.all([guideAsked(), areasOf(me), prospectsOf(me), rulesNow(SCOUT_RULES), rulesNow(PACK_RULES), atlasCategories(), placesToCheck(me), loadManual().catch(() => null), fieldHome(me)])
  // How many guests asked to be told of their own, the wanted ones alone (#1128, D516)
  const wanted = Object.fromEntries(prospects.flatMap(p => asked.prospects[p.id]?.wanted ? [[p.id, asked.prospects[p.id]!.asked]] : []))
  // And places in their areas that are no scout's yet, by the words guests read on the guide
  const mine = new Set(areas.filter(a => a.open).map(a => a.id))
  const askedFor = asked.nobodys.filter(n => mine.has(n.areaId)).map(({ title, path, asked }) => ({ title, path, asked }))
  return { wanted, askedFor, user: user.id, at: new Date().toISOString(), areas, prospects, edgeMetres: rules.edgeMetres, duplicateMetres: rules.duplicateMetres, pack, categories, ...places, field, help: manual ? partsFor(manual.pages, 'scout') : '' }
})
