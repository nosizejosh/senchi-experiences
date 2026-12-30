/**
 * The planner's rules as settings (#661, D267, D275): the values the code
 * was built with, which are each setting's default. Kept apart from the
 * groups' labels and bounds (`plannerRules.ts`, System → Planner) so guest
 * pages carry only numbers. The server sends the values now with each page
 * (`GET /api/planner-rules`, `usePlannerRules()`); a booking keeps the day's
 * rules it was made under (`booking.rules`).
 *
 * Times of day are minutes after midnight, Ghana time (420 is 07:00).
 */
import { PLACES_OFF, type PlacesNow } from './places'
import { KEEP_DEFAULTS, type KeepRules } from '../../../themes/shared/utils/keepOnPhone'

/** How the planner lays out a day (`dayLayout.ts`) */
export interface DayRules {
  [k: string]: number | string
  /** Accra to Senchi by road, minutes, each way */
  driveMinutes: number
  /** A transfer from Accra picks up at */
  pickup: number
  /** …and drives back no earlier than */
  returnNotBefore: number
  /** Home after this is late enough to say so */
  homeLate: number
  /** A day with no pick-up starts at */
  dayStart: number
  /** Days after the first start after breakfast */
  afterBreakfast: number
  /** A free day runs until */
  freeDayUntil: number
  /** A stay's check-in, from */
  checkIn: number
  /** Check-out from a lodge, until lodges give their own */
  checkOut: number
  /** Lunch from, and its last start */
  lunchFrom: number
  lunchLastStart: number
  /** Dinner from */
  dinnerFrom: number
  /** After a flight, a stop running past this is in the night */
  tooLate: number
  /** A flight with no landing time yet lands at */
  landsByDefault: number
  /** Free time shown between stops when at least this long */
  gapAtLeast: number
  /** Minutes between one stop and the next */
  buffer: number
  /** A stop with no length of its own takes this long, by kind */
  experienceMinutes: number
  mealMinutes: number
  dayPassMinutes: number
}

export const DAY_DEFAULTS: DayRules = {
  driveMinutes: 110, // the travel estimate to Senchi, so a day with nothing on the map says the time the rest of the site does (D470)
  pickup: 420,
  returnNotBefore: 1020,
  homeLate: 1260,
  dayStart: 540,
  afterBreakfast: 540,
  freeDayUntil: 1080,
  checkIn: 840,
  checkOut: 660,
  lunchFrom: 720,
  lunchLastStart: 930,
  dinnerFrom: 1110,
  tooLate: 1320,
  landsByDefault: 720,
  gapAtLeast: 45,
  buffer: 15,
  experienceMinutes: 120,
  mealMinutes: 75,
  dayPassMinutes: 300
}

/** Travel estimates by road (`nearYou.ts`, D182) */
export interface RoadRules {
  [k: string]: number | string
  /** Road distance over the straight line, in per cent (130 is 1.3 times) */
  roadFactorPercent: number
  /** Average speed on the way, km/h */
  roadKmh: number
  /** Minutes to get going (traffic out of town) */
  startMinutes: number
  /** A guest's spot is named by the nearest town within this, in kilometres (#889, D382) */
  nameWithinKm: number
  /** …and from this far, the name says how far out they are */
  outKm: number
  /** This close to Accra counts as leaving from there: no word about being collected closer */
  accraKm: number
  /** A stay this many minutes by road from the place chosen still counts as near it (#1270, D470) */
  reachMinutes: number
}

export const ROAD_DEFAULTS: RoadRules = { roadFactorPercent: 130, roadKmh: 60, startMinutes: 10, nameWithinKm: 25, outKm: 5, accraKm: 15, reachMinutes: 120 }

/** Airport pick-ups (`pickup.ts`, #540, D262) */
export interface PickupRules {
  [k: string]: number | string
  /** Minutes from landing to the car leaving, when the partner doesn't say */
  waitMinutes: number
  /** A drop-off gets to the airport this long before the flight, when the partner doesn't say (#644) */
  leadMinutes: number
  /** Big bags a car, when the product doesn't say */
  bagsPerCar: number
  /** Flights landing within this long of each other can share cars (#737); 0: never offered */
  shareMinutes: number
  /** Arrivals one pick-up takes */
  maxArrivals: number
  /** Big bags one arrival can bring */
  maxBags: number
}

export const PICKUP_DEFAULTS: PickupRules = { waitMinutes: 45, leadMinutes: 180, bagsPerCar: 4, shareMinutes: 60, maxArrivals: 8, maxBags: 40 }

/** The keep-or-skip deck (`deck.ts`). Each occasion's first day is the theme's own, set in System → Themes (#679, D294) */
export interface DeckRules {
  [k: string]: number | string
  /** Cards in the keep-or-skip deck */
  deckMax: number
}

export const DECK_DEFAULTS: DeckRules = { deckMax: 10 }

/** Everything a planner page needs, as `GET /api/planner-rules` sends it */
export interface PlannerRules { day: DayRules, road: RoadRules, pickup: PickupRules, deck: DeckRules, /** When the app is offered (#980) */ keep: KeepRules, /** Who finds places and roads (#1270, D467) */ places: PlacesNow }

export const PLANNER_DEFAULTS: PlannerRules = { day: DAY_DEFAULTS, road: ROAD_DEFAULTS, pickup: PICKUP_DEFAULTS, deck: DECK_DEFAULTS, keep: KEEP_DEFAULTS, places: PLACES_OFF }
