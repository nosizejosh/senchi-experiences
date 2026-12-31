import { and, asc, eq, gte, inArray, lte, ne } from 'drizzle-orm'
import { organization, product, scheduleException, scheduleRule, theme } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { addDaysIso, minNightsOn, quoteDay, roomsFree, type PriceBasis, type QuoteStop } from '../../shared/utils/quote'
import { sameRooms, suggestStays, type StayCandidate, type StayFit, type SuggestWeights } from '../../shared/utils/staySuggest'
import { takesChildren } from '../../shared/utils/stayFit'
import { nightGroups, nightsTotal, stayRatesOf } from '../../shared/utils/stayRates'
import { stayRateColumns } from './stayRateColumns'
import { bookingModeNow } from './instantPause'
import { readStaySpace } from '../../../booking/server/utils/staySpace'
import { takenByNight } from '../../../booking/shared/utils/staySpace'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { ROAD_RULES } from '../../shared/utils/plannerRules'
import { townOf } from './townOf'

const DAY_MS = 86_400_000

export interface StayAskInput {
  date: string
  nights: number
  guests: number
  /** How many of the guests are children (#866, D375): stays for adults only are left out */
  children?: number
  occasion?: string
  spend?: 'light' | 'middle' | 'treat'
  feel?: 'quiet' | 'lively'
  /** The stays the guest has already, joined by + (#867) */
  keep?: string
}

/**
 * Stays that fit a trip (#207, #216): the published stays that sleep the
 * group on every night, ranked by `suggestStays` with the given weights, each
 * option priced by the quote engine for its share of the group. Shared by
 * the public GET /api/stays/suggest and System → Suggestions' preview, which
 * also asks for each option's score and breakdown. The caller checks dates.
 */
export async function stayOptions(input: StayAskInput, weights: SuggestWeights, opts: { limit?: number, withScore?: boolean, /** A company's card prices by product id, for its host's stays (#641, D285) */ agreed?: { organizationId: string, prices: Map<string, number> } } = {}) {
  const { date, nights, guests, occasion, spend, feel } = input
  const limit = opts.limit ?? 12
  const withScore = !!opts.withScore
  const db = getAdminDB()
  // The occasion's own stay, if it has one, scores a little higher
  const [t] = occasion ? await db.select({ bundle: theme.defaultBundle }).from(theme).where(and(eq(theme.slug, occasion), ne(theme.status, 'hidden'))).limit(1) : []
  const rows = await db.select({
    id: product.id,
    slug: product.slug,
    name: product.name,
    organizationId: product.organizationId,
    supplierOrganizationId: product.supplierOrganizationId,
    priceBasis: product.priceBasis,
    guestPricePesewas: product.guestPricePesewas,
    minGuests: product.minGuests,
    maxGuests: product.maxGuests,
    minNights: product.minNights,
    ...stayRateColumns,
    bookingMode: bookingModeNow,
    photos: product.photos,
    stayFit: product.stayFit,
    lat: product.lat,
    lng: product.lng,
    partnerName: organization.name
  }).from(product)
    .innerJoin(organization, eq(organization.id, product.supplierOrganizationId))
    .where(and(eq(product.status, 'published'), eq(product.kind, 'stay_night')))
    .orderBy(asc(product.createdAt), asc(product.slug))
  // The public pages show the oldest published product with a slug; use the same one
  const agreedPrice = (p: { id: string, organizationId: string }) => p.organizationId === opts.agreed?.organizationId ? opts.agreed.prices.get(p.id) : undefined
  // Ranked and priced at what this person pays: the company's card, else the usual price (planDay() does the same)
  for (const r of rows) r.guestPricePesewas = agreedPrice(r) ?? r.guestPricePesewas
  const bySlug = new Map<string, (typeof rows)[number]>()
  for (const r of rows) if (!bySlug.has(r.slug)) bySlug.set(r.slug, r)
  const priced = [...bySlug.values()].filter(p => p.guestPricePesewas != null && p.maxGuests)
  const chosen = priced.filter(p => takesChildren(p.stayFit, input.children ?? 0))
  // The planner says why a guest's own pick went (#866)
  const adultsOnly = priced.filter(p => !chosen.includes(p)).map(p => p.slug)
  const prefer = t?.bundle?.map(b => b.product).find(s => bySlug.has(s)) ?? null

  const leaving = new Date(Date.parse(`${date}T00:00:00Z`) + nights * DAY_MS).toISOString().slice(0, 10)
  const ids = chosen.map(r => r.id)
  const [rules, exceptions] = ids.length
    ? await Promise.all([
        db.select().from(scheduleRule).where(inArray(scheduleRule.productId, ids)),
        db.select().from(scheduleException).where(and(inArray(scheduleException.productId, ids), gte(scheduleException.onDate, date), lte(scheduleException.onDate, leaving)))
      ])
    : [[], []]
  const stayDates = Array.from({ length: Math.max(1, nights) }, (_, n) => addDaysIso(date, n))
  // Nights already sold, or taken by the rooms sharing a stay's space (#274, D314)
  const space = await readStaySpace(db, ids, date, leaving)
  const stopOf = (p: (typeof chosen)[number]): QuoteStop => ({
    taken: takenByNight(space, p.id, stayDates),
    product: p.slug,
    label: p.name,
    priceBasis: p.priceBasis as PriceBasis,
    guestPricePesewas: p.guestPricePesewas,
    minGuests: p.minGuests,
    maxGuests: p.maxGuests,
    minNights: p.minNights,
    rates: stayRatesOf(p),
    bookingMode: p.bookingMode,
    rules: rules.filter(r => r.productId === p.id).map(r => ({ daysOfWeek: r.daysOfWeek, startTimes: r.startTimes, capacityPerSlot: r.capacityPerSlot, validFrom: r.validFrom, validTo: r.validTo, minNights: r.minNights })),
    exceptions: exceptions.filter(x => x.productId === p.id).map(x => ({ onDate: x.onDate, closed: x.closed, capacity: x.capacity }))
  })

  const slugById = new Map(chosen.map(p => [p.id, p.slug]))
  const candidates: StayCandidate[] = chosen.map(p => ({
    slug: p.slug,
    name: p.name,
    // A part of another stay (#274): never put together with the whole it is part of
    partOf: slugById.get(space.kin.get(p.id)?.whole ?? '') ?? null,
    sleeps: p.maxGuests!,
    roomsFree: roomsFree(stopOf(p), date, nights),
    // What a night costs on these dates, on average (#209): weekend and peak nights count at their own rates
    pricePesewas: Math.round(nightsTotal(nightGroups(p.guestPricePesewas!, stayRatesOf(p), stayDates)) / stayDates.length),
    onRequest: p.bookingMode !== 'instant',
    own: p.supplierOrganizationId === p.organizationId,
    // A together key joins units of one supplier only (#208, D263): two places typing the same key never meet
    fit: p.stayFit ? { ...(p.stayFit as StayFit), together: (p.stayFit as StayFit).together ? `${p.supplierOrganizationId}:${(p.stayFit as StayFit).together}` : null } : null,
    // The fewest nights for this arrival day (#215): stays that need more than the trip has are left out
    minNights: minNightsOn(stopOf(p), date).nights
  }))
  // Up to 12 by default, so a stay the guest picked is still recognised as fitting when it isn't in the top few
  const all = suggestStays(candidates, { occasion: occasion ?? null, guests, nights, spend: spend ?? null, feel: feel ?? null, prefer }, Infinity, weights)
  const ranked = all.slice(0, limit)
  // And the rooms the guest has, wherever they rank, so a plan from the Stays door or a link keeps them while they fit (#867)
  const kept = input.keep && all.find(o => sameRooms(o.key) === sameRooms(input.keep!))
  if (kept && !ranked.includes(kept)) ranked.push(kept)

  const road = await rulesNow(ROAD_RULES)
  // Each option priced by the quote engine, every unit for its own share of the group
  const options = ranked.map((o) => {
    const q = quoteDay(o.picks.map(pk => ({ ...stopOf(bySlug.get(pk.slug)!), guests: o.picks.length > 1 ? pk.guests : undefined })), { date, guests, nights, depositPercent: 100 })
    return {
      key: o.key,
      sleeps: o.sleeps,
      why: o.why,
      tight: o.tight,
      ...(withScore ? { score: o.score, breakdown: o.breakdown } : {}),
      totalPesewas: q.totalPesewas,
      /** At least one of its units is at the company's price (#641) */
      agreed: o.picks.some(pk => agreedPrice(bySlug.get(pk.slug)!) != null),
      bookable: q.bookable,
      picks: o.picks.map((pk, i) => {
        const p = bySlug.get(pk.slug)!
        const line = q.lines[i]!
        return {
          slug: p.slug,
          name: p.name,
          partnerName: p.partnerName,
          // Where it is, for how near it is to the day's stops, worked out on the phone (#1270, D470)
          place: p.lat != null && p.lng != null ? { lat: p.lat, lng: p.lng } : null,
          town: townOf(p, road),
          photo: p.photos?.[0] ?? null,
          sleeps: p.maxGuests,
          rooms: pk.rooms,
          guests: pk.guests,
          amountPesewas: line.amountPesewas,
          unitLabel: line.unitLabel,
          nightRates: line.nightRates ?? null,
          availability: line.availability
        }
      })
    }
  }).filter(o => o.bookable)
  // A tight option names the cheapest roomier one that costs more (#214): "F2 is GH₵293 more and roomier"
  const roomy = options.filter(o => !o.tight && o.totalPesewas != null)
  const withRoomier = options.map((o) => {
    if (!o.tight || o.totalPesewas == null) return { ...o, roomier: null }
    const r = roomy.filter(x => x.totalPesewas! >= o.totalPesewas!).sort((a, b) => a.totalPesewas! - b.totalPesewas!)[0]
    return { ...o, roomier: r ? { key: r.key, names: r.picks.map(p => p.name), morePesewas: r.totalPesewas! - o.totalPesewas! } : null }
  })

  // Stays left out only for being too short for these nights (#215): the planner keeps a guest's own pick and offers the nights
  const tooShort = candidates.filter(c => (c.minNights ?? 1) > nights).map(c => ({ slug: c.slug, minNights: c.minNights! }))
  // Stays that would sleep everyone but for what's sold those nights (#274): the planner says a guest's pick is taken, not too small
  const taken = chosen.filter((p) => {
    const rooms = Math.ceil(guests / p.maxGuests!)
    const stop = stopOf(p)
    return rooms > roomsFree(stop, date, nights) && rooms <= roomsFree({ ...stop, taken: undefined }, date, nights)
  }).map(p => p.slug)
  return { date, nights, guests, options: withRoomier, tooShort, taken, adultsOnly }
}
