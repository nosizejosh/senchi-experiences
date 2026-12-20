/**
 * The planner's rules as settings (#661, D267, D275): System → Planner.
 * Four groups, each defaulting to how the planner was built
 * (`plannerDefaults.ts`). Server and System only: guest pages get the values
 * from `GET /api/planner-rules`, never these labels.
 */
import { rulesAsMade, type RuleGroup } from '../../../shared/shared/utils/ruleSettings'
import { DAY_DEFAULTS, DECK_DEFAULTS, PICKUP_DEFAULTS, ROAD_DEFAULTS, type DayRules, type DeckRules, type PickupRules, type RoadRules } from './plannerDefaults'

const time = (key: string, label: string, min: number, max: number, help?: string) => ({ key, kind: 'number' as const, label, unit: 'time' as const, min, max, step: 15, ...(help ? { help } : {}) })
const minutes = (key: string, label: string, min: number, max: number, help?: string, step = 5) => ({ key, kind: 'number' as const, label, unit: 'minutes' as const, min, max, step, ...(help ? { help } : {}) })

export const DAY_RULES: RuleGroup<DayRules> = {
  key: 'planner_day',
  title: 'The planner\'s day',
  intro: 'How the planner lays out a day against the sky (D40): times are suggestions until each partner confirms theirs, and a schedule\'s start times win. A booking keeps the day it was made with; plans and quotes follow these.',
  fields: [
    minutes('driveMinutes', 'Accra to Senchi by road, each way', 30, 240, 'The brief\'s 90 minutes; a pick-up\'s own travel estimate wins where it has one.'),
    time('pickup', 'A transfer from Accra picks up at', 300, 600),
    time('returnNotBefore', '…and drives back no earlier than', 840, 1200, 'Spare time before it shows as free time.'),
    time('homeLate', 'Home after this is late, and the planner says so', 1140, 1380),
    time('dayStart', 'A day with no pick-up starts at', 420, 660),
    time('afterBreakfast', 'Later days start after breakfast at', 420, 660),
    time('freeDayUntil', 'A free day runs until', 900, 1260),
    time('checkIn', 'A stay\'s check-in, from', 720, 1020),
    time('checkOut', 'Check-out, until lodges give their own', 540, 780),
    time('lunchFrom', 'Lunch is served from', 660, 840),
    time('lunchLastStart', '…and starts no later than', 810, 1020),
    time('dinnerFrom', 'Dinner is served from', 1020, 1230),
    time('tooLate', 'After a flight, a stop running past this is in the night', 1200, 1425),
    time('landsByDefault', 'A flight with no landing time yet is laid out at', 360, 1260),
    minutes('gapAtLeast', 'Free time shows between stops when at least', 15, 180),
    minutes('buffer', 'Between one stop and the next', 0, 60),
    minutes('experienceMinutes', 'An experience with no length of its own', 15, 600, undefined, 15),
    minutes('mealMinutes', 'A meal with no length of its own', 15, 600, undefined, 15),
    minutes('dayPassMinutes', 'A day pass with no length of its own', 15, 600, undefined, 15)
  ],
  defaults: DAY_DEFAULTS,
  // The other times' bounds can't cross; lunch's can
  cross: s => s.lunchFrom >= s.lunchLastStart ? 'Lunch\'s last start must be after it is first served.' : null
}

export const ROAD_RULES: RuleGroup<RoadRules> = {
  key: 'near_you',
  title: 'Travel estimates',
  intro: 'How the site estimates time by road from a guest\'s starting place (Near you) and from the airport (D182). Estimates, said as "about 1 h 40", never to the minute.',
  fields: [
    { key: 'roadFactorPercent', kind: 'number', label: 'Road distance over the straight line', help: '130% means the road is 1.3 times the straight line.', unit: 'percent', min: 100, max: 200 },
    { key: 'roadKmh', kind: 'number', label: 'Average speed on the way', unit: 'kmh', min: 20, max: 100 },
    { key: 'startMinutes', kind: 'number', label: 'Minutes to get going', help: 'Traffic out of town, added to every trip of a kilometre or more.', unit: 'minutes', min: 0, max: 60 }
  ],
  defaults: ROAD_DEFAULTS
}

export const PICKUP_RULES: RuleGroup<PickupRules> = {
  key: 'airport_pickup',
  title: 'Airport pick-ups',
  intro: 'Defaults and limits for a pick-up from Kotoka (#540, D262). A product\'s own wait and big bags a car win where the partner set them.',
  fields: [
    { key: 'waitMinutes', kind: 'number', label: 'From landing to the car leaving', help: 'Immigration, bags and customs, when the partner doesn\'t say.', unit: 'minutes', min: 15, max: 120 },
    { key: 'bagsPerCar', kind: 'number', label: 'Big bags a car, when the product doesn\'t say', unit: 'count', min: 1, max: 10 },
    { key: 'maxArrivals', kind: 'number', label: 'Arrivals one pick-up takes', help: 'More is a quote: the guest is told to ask a person.', unit: 'count', min: 1, max: 20 },
    { key: 'maxBags', kind: 'number', label: 'Big bags one arrival can bring', unit: 'count', min: 1, max: 100 }
  ],
  defaults: PICKUP_DEFAULTS
}

const WEEKDAYS = [{ value: '0', label: 'Sunday' }, { value: '1', label: 'Monday' }, { value: '2', label: 'Tuesday' }, { value: '3', label: 'Wednesday' }, { value: '4', label: 'Thursday' }, { value: '5', label: 'Friday' }, { value: '6', label: 'Saturday' }]

export const DECK_RULES: RuleGroup<DeckRules> = {
  key: 'planner',
  title: 'Ideas and first days',
  intro: 'The keep-or-skip deck, and the day a plan starts on when the guest hasn\'t chosen one (always three or more days ahead, so partners have notice).',
  fields: [
    { key: 'deckMax', kind: 'number', label: 'Cards in the keep-or-skip deck', help: 'At most 12: a day is priced with up to 12 stops.', unit: 'count', min: 3, max: 12 },
    { key: 'businessTripStart', kind: 'choice', label: 'A business trip starts on', help: 'Midweek nights.', options: WEEKDAYS },
    { key: 'romanticWeekendStart', kind: 'choice', label: 'A romantic weekend starts on', options: WEEKDAYS },
    { key: 'funeralWeekendStart', kind: 'choice', label: 'A funeral weekend starts on', options: WEEKDAYS },
    { key: 'otherStart', kind: 'choice', label: 'Every other occasion starts on', options: WEEKDAYS }
  ],
  defaults: DECK_DEFAULTS
}

/** What a booking keeps of these (`booking.rules`): the day, travel and the pick-up's wait it was laid out with */
export interface BookingRuleSnapshot { planner_day?: unknown, near_you?: unknown, airport_pickup?: unknown }

/**
 * The layout a booking was made with (forward only, D267): its own rules, or
 * for a booking made before they were settings (none kept), the defaults,
 * which were the code's values then.
 */
export function layoutRulesOf(snapshot: unknown): { rules: DayRules, road: RoadRules, airportWait: number } {
  const r = (snapshot && typeof snapshot === 'object' ? snapshot : {}) as BookingRuleSnapshot
  return { rules: rulesAsMade(DAY_RULES, r.planner_day), road: rulesAsMade(ROAD_RULES, r.near_you), airportWait: rulesAsMade(PICKUP_RULES, r.airport_pickup).waitMinutes }
}
