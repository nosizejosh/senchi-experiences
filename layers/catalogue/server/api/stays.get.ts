import { getAdminDB } from '~~/server/utils/db-admin'
import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { z } from '../../../shared/app/utils/zod'
import { isIsoDate, quoteDay } from '../../shared/utils/quote'
import { priceVaries } from '../../shared/utils/stayRates'
import { takesChildren } from '../../shared/utils/stayFit'
import { rangeOffer } from '../../shared/utils/stayOffers'
import { bandOf } from '../../shared/utils/staySuggest'
import { ROAD_RULES } from '../../shared/utils/plannerRules'
import { readOnSale } from '../utils/readOnSale'
import { getSuggestWeights } from '../utils/suggestWeights'
import { townOf } from '../utils/townOf'
import { starTotals } from '../../../booking/server/utils/ratings'
import { ratingBrief } from '../../../booking/shared/utils/ratings'
import { aheadWords, BOOKING_RULES, earliestBookable, latestBookable, tooSoonWords } from '../../../booking/shared/utils/bookingRules'

/**
 * GET /api/stays?date=&nights=&guests=&children= — public (#196, the Stays door).
 * Published stays for a first night, each priced for the nights and group by
 * the quote engine (D39), and the published experiences, meals and day passes
 * open on each day of the stay, from arrival to the day you leave (#201). A stay is only free when
 * every one of its nights is (the worst night wins), counting what is sold and
 * held on it and on the rooms that share its space (#274). Everything that sets an
 * amount comes from the database; no rates, markups, contacts or guest data.
 * Each stay says where it is, its price band and its feel (#1270, D470): the
 * page sorts and filters on the phone, so we never hear where a guest is going.
 * Nothing is held. Rate-limited like the quote.
 */
const query = z.object({
  date: z.string().refine(isIsoDate, 'date must be YYYY-MM-DD'),
  nights: z.coerce.number().int().min(1).max(14).default(1),
  guests: z.coerce.number().int().min(1).max(200).default(2),
  /** How many of them are children: only what may be put together leaves out the stays for adults only (#866); each stay in the list says it itself */
  children: z.coerce.number().int().min(0).max(199).default(0)
})

const DAY_MS = 86_400_000
const FITS = ['experience', 'meal', 'day_pass']

export default defineEventHandler(async (event) => {
  if (!allowRequest(`stays:${clientIp(event)}`, 60, 60_000)) {
    throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  }
  const parsed = query.safeParse(getQuery(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Give a date (YYYY-MM-DD), 1 to 14 nights and 1 to 200 guests.' })
  const { date, nights, guests, children } = parsed.data
  const today = new Date().toISOString().slice(0, 10)
  const ahead = await rulesNow(BOOKING_RULES)
  if (date < today) throw createError({ statusCode: 400, statusMessage: 'That date has passed.' })
  // The first day people can book from is a setting (#858, D350): the pages offer no earlier day, and the server refuses one
  if (date < earliestBookable(ahead)) throw createError({ statusCode: 400, statusMessage: tooSoonWords(ahead) })
  if (date > latestBookable(ahead)) throw createError({ statusCode: 400, statusMessage: `Plans open up to ${aheadWords(ahead.horizonDays)} ahead.` })

  // From the arrival day to the day you leave: stays are checked on every night, the rest on every day (#201)
  const leaving = new Date(Date.parse(`${date}T00:00:00Z`) + nights * DAY_MS).toISOString().slice(0, 10)
  const { chosen, rules, stopOf, places } = await readOnSale(getAdminDB(), { kinds: ['stay_night', ...FITS], from: date, leaving })
  // One quote per product: units, amount, and availability (a stay on every night, #201)
  const quoted = chosen.map(p => ({ p, line: quoteDay([stopOf(p)], { date, guests, nights, depositPercent: 100 }).lines[0]! }))

  const [road, weights] = await Promise.all([rulesNow(ROAD_RULES), getSuggestWeights()])
  const rated = await starTotals(quoted.filter(q => q.p.kind === 'stay_night').map(q => q.p.id))

  // No one stay fits the group: the cheapest rooms of one place put together (#867, D376), the price the When and who sheet gives
  const stays = quoted.filter(q => q.p.kind === 'stay_night' && takesChildren(q.p.stayFit, children))
  const offer = stays.some(q => q.line.availability === 'open' || q.line.availability === 'on_request') ? null : rangeOffer(stays.map(q => stopOf(q.p)), { date, nights }, guests, { places })

  setHeader(event, 'cache-control', 'no-store')
  return {
    date,
    nights,
    guests,
    together: offer?.together ? { rooms: offer.together, amountPesewas: offer.pricePesewas, sleeps: offer.sleeps, onRequest: !!offer.onRequest } : null,
    stays: quoted.filter(q => q.p.kind === 'stay_night').map(({ p, line }) => ({
      slug: p.slug,
      name: p.name,
      partnerName: p.partnerName,
      place: p.lat != null && p.lng != null ? { lat: p.lat, lng: p.lng } : null,
      town: townOf(p, road),
      // Light, middle or a treat, as the planner's suggestions read it (#207); null when nothing says
      band: p.stayFit?.band ?? (p.guestPricePesewas != null && p.maxGuests ? bandOf({ pricePesewas: p.guestPricePesewas, sleeps: p.maxGuests, fit: null }, weights) : null),
      feel: p.stayFit?.feel ?? [],
      // What guests who went gave it, only once enough have (#774, D464)
      rating: ratingBrief(rated.totals.get(p.id), rated.rules),
      photo: p.photos?.[0] ?? null,
      // Every photo, for the card's swipe (#226)
      photos: p.photos ?? [],
      guestPricePesewas: p.guestPricePesewas,
      priceBasis: p.priceBasis,
      amountPesewas: line.amountPesewas,
      unitLabel: line.unitLabel,
      // The nights by rate when they aren't all the weekday rate (#209), and whether the price a night changes
      nightRates: line.nightRates ?? null,
      priceFrom: priceVaries(p),
      note: line.note,
      availability: line.availability,
      // Too small for the group on any date: all its rooms together sleep fewer than the group (#210)
      // Fewer nights than it takes from this arrival day (#215); and how many it suits, when fewer than it sleeps (#214)
      minNights: line.minNights,
      bestFor: p.stayFit?.comfortableFor && p.maxGuests && p.stayFit.comfortableFor < p.maxGuests ? p.stayFit.comfortableFor : null,
      // Adults only, and its cots when it has said (#866, D375): the pages leave it out for children, and say why
      adultsOnly: !!p.stayFit?.adultsOnly,
      cots: p.stayFit?.cots ?? null,
      tooSmall: !!p.maxGuests && rules.some(r => r.productId === p.id) && p.maxGuests * Math.max(...rules.filter(r => r.productId === p.id).map(r => r.capacityPerSlot)) < guests,
      sleepsUpTo: p.maxGuests && rules.some(r => r.productId === p.id) ? p.maxGuests * Math.max(...rules.filter(r => r.productId === p.id).map(r => r.capacityPerSlot)) : null
    })),
    // What's open on each day of the stay, 0 (arrival) to `nights` (the day you leave)
    fits: quoted.filter(q => FITS.includes(q.p.kind)).map(({ p }) => {
      const days = Array.from({ length: nights + 1 }, (_, d) => quoteDay([{ ...stopOf(p), day: d }], { date, guests, nights, depositPercent: 100 }).lines[0]!)
        .filter(l => l.availability === 'open' || l.availability === 'on_request')
      return { p, days }
    }).filter(f => f.days.length).map(({ p, days }) => ({
      slug: p.slug,
      name: p.name,
      kind: p.kind,
      partnerName: p.partnerName,
      photo: p.photos?.[0] ?? null,
      // Each day it's open, with its start times that day
      days: days.map(l => ({ day: l.day, date: l.date, startTimes: l.startTimes, availability: l.availability }))
    }))
  }
})
