import { rulesNow } from '~~/server/utils/ruleSettings'
import { KEEP_RULES } from '../../../themes/shared/utils/keepOnPhone'
import { DAY_RULES, DECK_RULES, PICKUP_RULES, ROAD_RULES } from '../../shared/utils/plannerRules'

/**
 * GET /api/planner-rules — public (#661, D275). The planner's rules as
 * System → Planner has them now: the day's times and lengths, travel
 * estimates, airport pick-ups' defaults and limits, the deck's size, and when the app is offered (#980) (each
 * occasion's first day comes with its theme, #679). Platform settings, nothing about anyone; guest pages
 * read it on the server with the page (`usePlannerRules()`), so a first visit
 * makes no extra request. Kept a minute on the way.
 */
export default defineEventHandler(async (event) => {
  const [day, road, pickup, deck, keep] = await Promise.all([rulesNow(DAY_RULES), rulesNow(ROAD_RULES), rulesNow(PICKUP_RULES), rulesNow(DECK_RULES), rulesNow(KEEP_RULES)])
  setHeader(event, 'cache-control', 'public, max-age=60')
  return { day, road, pickup, deck, keep }
})
