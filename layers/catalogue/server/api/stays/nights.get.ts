import { getAdminDB } from '~~/server/utils/db-admin'
import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { z } from '../../../../shared/app/utils/zod'
import { addDaysIso, isIsoDate } from '../../../shared/utils/quote'
import { STAY_NIGHTS_MOST } from '../../../shared/utils/stayNights'
import { nightOffers, rangeOffer } from '../../../shared/utils/stayOffers'
import { takesChildren } from '../../../shared/utils/stayFit'
import { ROAD_RULES } from '../../../shared/utils/plannerRules'
import { readOnSale } from '../../utils/readOnSale'
import { townOf } from '../../utils/townOf'
import { fromTown, TOWNS } from '../../../app/lib/ghanaTowns'
import { BOOKING_RULES, earliestBookable, latestBookable } from '../../../../booking/shared/utils/bookingRules'

/** The most nights the calendar asks for at once (ten weeks), and the most ranges */
const NIGHTS_AT_ONCE = 70
const RANGES_AT_ONCE = 24

/**
 * GET /api/stays/nights?guests=&children=&from=&to=&ranges=&stay= — public (#827,
 * D352): what the When and who sheet shows. `from` to `to` (70 nights at
 * most) answers each night's lowest price for the group, whether it is free
 * and why not; `ranges` (`2026-12-25:2,2027-01-01:2`, 24 at most) the lowest
 * price for each on one stay free every night. With `stay`, that stay alone.
 * When no one stay fits the group, the price is for rooms of one place put
 * together, and a range names them (`together`, #867, D376).
 * With `children` (or a baby in a cot), stays for adults only are left out (#866, D375).
 * With `by=town`, the same for each town that has stays, all in one answer
 * (`towns`, #1270, D470): the sheet shows the one the guest chose, and we
 * never hear which.
 * Every amount is the quote engine's. Nights before the first day people can
 * book from, or past the last, are left out. No rates, markups or
 * guest data; nothing is held. Rate-limited like the quote.
 */
const day = z.string().refine(isIsoDate)
const query = z.object({
  guests: z.coerce.number().int().min(1).max(200).default(2),
  children: z.coerce.number().int().min(0).max(199).default(0),
  from: day.optional(),
  to: day.optional(),
  ranges: z.string().regex(/^\d{4}-\d{2}-\d{2}:\d{1,2}(,\d{4}-\d{2}-\d{2}:\d{1,2})*$/).optional(),
  stay: z.string().regex(/^[a-z0-9-]{2,80}$/).optional(),
  by: z.literal('town').optional()
})

export default defineEventHandler(async (event) => {
  if (!allowRequest(`stay-nights:${clientIp(event)}`, 60, 60_000)) {
    throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  }
  const bad = () => createError({ statusCode: 400, statusMessage: `Give 1 to 200 guests, and up to ${NIGHTS_AT_ONCE} nights (from, to) or ${RANGES_AT_ONCE} ranges (2026-12-25:2).` })
  const parsed = query.safeParse(getQuery(event))
  if (!parsed.success) throw bad()
  const { guests, children, stay } = parsed.data
  // A baby in a cot is one of the children and not of the guests, so as many as the guests is fine
  if (children > guests) throw bad()
  const rules = await rulesNow(BOOKING_RULES)
  const first = earliestBookable(rules)
  const last = latestBookable(rules)
  const inside = (d: string) => d >= first && d <= last

  const asked = (parsed.data.ranges?.split(',') ?? []).map((x) => {
    const [date, nights] = x.split(':')
    return { date: date!, nights: Number(nights) }
  })
  if (asked.length > RANGES_AT_ONCE || asked.some(r => !isIsoDate(r.date) || r.nights < 1 || r.nights > STAY_NIGHTS_MOST)) throw bad()
  const ranges = asked.filter(r => inside(r.date))

  let calendar: { from: string, to: string } | null = null
  if (parsed.data.from || parsed.data.to) {
    const { from, to } = parsed.data
    if (!from || !to || from > to || addDaysIso(from, NIGHTS_AT_ONCE) <= to) throw bad()
    const inFrom = from < first ? first : from
    const inTo = to > last ? last : to
    if (inFrom <= inTo) calendar = { from: inFrom, to: inTo }
  }

  setHeader(event, 'cache-control', 'no-store')
  const dates = [...ranges.flatMap(r => [r.date, addDaysIso(r.date, r.nights)]), ...(calendar ? [calendar.from, addDaysIso(calendar.to, 1)] : [])].sort()
  if (!dates.length) return { guests, nights: [], ranges: [], ...(parsed.data.by ? { stays: 0, towns: [] } : {}) }
  const { chosen, stopOf, places } = await readOnSale(getAdminDB(), { kinds: ['stay_night'], from: dates[0]!, leaving: dates.at(-1)!, slug: stay })
  const taking = chosen.filter(p => takesChildren(p.stayFit, children))
  const stops = taking.map(stopOf)
  // Nothing left because of the children, not because nothing is on sale
  const none = chosen.length && !stops.length ? 'adults' : undefined
  // Most nights ask the same of the same rooms: worked out once (#867)
  const tried: TriedSets = new Map()
  const offers = (of: typeof stops, why: typeof none) => ({
    nights: calendar ? nightOffers(of, { ...calendar, guests, none: why, places, tried }) : [],
    ranges: ranges.map(r => rangeOffer(of, r, guests, { none: why, places, tried }))
  })
  if (!parsed.data.by) return { guests, ...offers(stops, none) }

  const road = await rulesNow(ROAD_RULES)
  const townBySlug = new Map(chosen.map(p => [p.slug, townOf(p, road)]))
  const names = [...new Set(townBySlug.values())].filter((t): t is string => !!t)
  const towns = names.map((name) => {
    const here = stops.filter(s => townBySlug.get(s.product) === name)
    const { slug, lat, lng } = fromTown(TOWNS.find(t => t.name === name)!)
    return { name, slug, lat, lng, stays: here.length, ...offers(here, here.length ? undefined : 'adults') }
  }).sort((a, b) => b.stays - a.stays || a.name.localeCompare(b.name))
  return { guests, stays: stops.length, ...offers(stops, none), towns }
})
