import { rulesNow } from '~~/server/utils/ruleSettings'
import { ROAD_RULES } from '../../shared/utils/plannerRules'
import { builtinPlaces } from '../services/places/builtin'
import type { PlaceService } from '../services/places/types'

/** The one door to places and roads (#1270). Built in for now; a provider is chosen here once D467 has them */
export async function placeService(): Promise<PlaceService> {
  return builtinPlaces(await rulesNow(ROAD_RULES))
}
