import { and, asc, eq, gte, inArray, isNotNull, isNull, ne, or, sql, type SQL } from 'drizzle-orm'
import { groupMember, groupPlan, groupTraveller, product, theme, type GroupPlanBody } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { trace } from '../../../activity/server/utils/trace'
import { bump, heldOrBooked, linkedBooking, planStops, rosterOf, staysAmong, type GroupRow, type MemberRow } from '../../../groups/server/utils/groupData'
import { planTown } from '../../../groups/server/utils/planTown'
import { openedUp, tellOpened } from '../../../groups/server/utils/groupAsks'
import { GROUP_RULES } from '../../../groups/shared/utils/groupRules'
import { applyRoster } from '../../../groups/shared/utils/groupRoster'
import { cleanFirstName } from '../../../groups/shared/utils/groupPlan'
import { planDay, planRequest } from '../../../catalogue/server/utils/planQuote'
import { closesOn, openProblem, openState, organiserLine, placesProblem, type OpenState } from '../../shared/utils/organisers'
import { ORGANISER_RULES, type OrganiserRules } from '../../shared/utils/organiserRules'
import { isLive, organiserById, organisersOn, photoAddress, type OrganiserRow } from './organiserData'
import { publicOrganisers } from './publicOrganisers'

/**
 * A trip open to join (#892, D416): a shared plan an approved organiser has
 * opened, with places and a last day. Everything a stranger is given about it
 * is `strangerTrip()`, built field by field: the day, the price a person, the
 * places left and the organiser's name. Never who is going, a comment, a
 * vote, a note or where to meet.
 */
type Db = ReturnType<typeof getAdminDB>
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
const today = () => new Date().toISOString().slice(0, 10)
const refuse = (statusCode: number, statusMessage: string, data?: unknown) => createError({ statusCode, statusMessage, data })

const CLOSED_WORDS: Record<Exclude<OpenState, 'open'>, string> = {
  full: 'Every place is taken. If someone drops out, their place opens here again.',
  closed: 'Joining has closed, so the group is set.',
  booked: 'The trip is booked, so the group is set.',
  paused: 'Nobody new can join this trip just now.'
}

const namedOn = (db: Db | Tx, groupId: string) => db.$count(groupTraveller, and(eq(groupTraveller.groupId, groupId), isNull(groupTraveller.removedAt)))

/** Where joining stands, read in the caller's transaction once it holds the plan's lock. `live` is asked before it */
async function stateOf(db: Db | Tx, g: Pick<GroupRow, 'id' | 'openNow' | 'openPlaces' | 'openUntil' | 'onDate'>, live: boolean) {
  const named = await namedOn(db, g.id)
  const state = openState({ live, now: g.openNow, places: g.openPlaces, until: g.openUntil, named, booked: await linkedBooking(db, g.id), firstDay: g.onDate }, today())
  return { state, named, left: Math.max(0, (g.openPlaces ?? 0) - named) }
}

/** The organiser of a plan, and whether they're live now */
async function organiserOfPlan(g: Pick<GroupRow, 'organiserId'>): Promise<{ organiser: OrganiserRow | null, live: boolean }> {
  const organiser = g.organiserId ? await organiserById(g.organiserId) : null
  return { organiser, live: !!organiser && isLive(organiser, await organisersOn()) }
}

/** Who organised the trip a booking is of, for its page (#992): their name, and their page's address while it is open */
export async function organiserOfTrip(groupPlanId: string): Promise<{ name: string, slug: string | null } | null> {
  const [g] = await getAdminDB().select({ organiserId: groupPlan.organiserId }).from(groupPlan).where(eq(groupPlan.id, groupPlanId)).limit(1)
  const { organiser, live } = g ? await organiserOfPlan(g) : { organiser: null, live: false }
  return organiser ? { name: organiser.name, slug: live ? organiser.slug : null } : null
}

/* ----- What it costs a person ----- */

export interface OpenPrice { perPersonPesewas: number | null, /** Stops still being priced: the figure is what the rest comes to */ toConfirm: string[], /** The group it is worked out for: every place on an open trip */ people: number, /** Over the host's own quote size: the host confirms the price first (D295) */ hostPrices: boolean }
const prices = new Map<string, { at: number, price: Promise<OpenPrice> }>()
/** Prices are worked out once a minute for a plan as it stands: an organiser's page shows several, and anyone may load it */
const PRICE_KEPT_MS = 60_000
export function openPrice(g: Pick<GroupRow, 'id' | 'version' | 'plan'>): Promise<OpenPrice> {
  const key = `${g.id}:${g.version}`
  const had = prices.get(key)
  if (had && Date.now() - had.at < PRICE_KEPT_MS) return had.price
  if (prices.size > 500) prices.clear()
  const price = priceNow(g)
  prices.set(key, { at: Date.now(), price })
  return price
}
async function priceNow(g: Pick<GroupRow, 'id' | 'plan'>): Promise<OpenPrice> {
  try {
    const p = g.plan
    const parsed = planRequest.parse({ theme: p.theme, date: p.date, guests: p.guests, ...(p.nights ? { nights: p.nights } : {}), stops: p.stops.map(s => (s.day || s.guests) ? { product: s.product, ...(s.day ? { day: s.day } : {}), ...(s.guests ? { guests: s.guests } : {}) } : s.product) })
    const { quote, hostPrices } = await planDay(parsed, { groupPlanId: g.id })
    const open = quote.lines.filter(l => l.amountPesewas == null).map(l => p.stops.find(s => s.product === l.product)?.label ?? 'One stop')
    return { people: p.guests, hostPrices, perPersonPesewas: quote.perPersonPesewas ?? (quote.pricedTotalPesewas ? Math.ceil(quote.pricedTotalPesewas / p.guests) : null), toConfirm: open }
  }
  catch {
    return { perPersonPesewas: null, toConfirm: [], people: g.plan.guests, hostPrices: false }
  }
}

/* ----- Views ----- */

export interface OpenTripView {
  state: OpenState
  places: number
  left: number
  until: string
  organiser: { name: string, slug: string | null, photo: string | null } | null
  /** Places one person can take, themselves included */
  placesEach: number
  price: OpenPrice
  /** For someone in it: whether the organiser has their number (D417) */
  sharing: boolean | null
  /** They opened it, so they may change it and read the numbers */
  runs: boolean
}
/** The part of an opened plan about joining, for a stranger and a member alike; null for a plan never opened */
export async function openViewOf(g: GroupRow, me: MemberRow | null): Promise<OpenTripView | null> {
  if (!g.openedAt) return null
  const { organiser, live } = await organiserOfPlan(g)
  const [s, rules, price] = await Promise.all([stateOf(getAdminDB(), g, live), rulesNow(ORGANISER_RULES), openPrice(g)])
  return {
    state: s.state,
    places: g.openPlaces ?? 0,
    left: s.left,
    until: g.openUntil && g.openUntil < g.onDate ? g.openUntil : g.onDate,
    // Paused: the page behind the link is closed, and their photo with it
    organiser: organiser ? { name: organiser.name, slug: live ? organiser.slug : null, photo: live ? photoAddress(organiser) : null } : null,
    placesEach: rules.placesEach,
    price,
    sharing: me ? me.sharePhone : null,
    runs: !!me && me.role === 'organiser' && g.openedBy === me.id
  }
}

/** How joining stands, for a page asking whether anything changed: a pause, a last day gone by or a booking moves no version */
export async function openStamp(g: GroupRow): Promise<string> {
  if (!g.openedAt) return ''
  const { live } = await organiserOfPlan(g)
  return (await stateOf(getAdminDB(), g, live)).state
}

/** What someone who hasn't joined is given of an opened plan: its day without where to meet, and nothing about anyone going */
export async function strangerTrip(g: GroupRow) {
  const [[t], stops] = await Promise.all([
    getAdminDB().select({ name: theme.name, tokens: theme.tokens }).from(theme).where(eq(theme.slug, g.themeSlug)).limit(1),
    planStops(g.plan, g.id)
  ])
  return {
    theme: g.themeSlug,
    occasion: t?.name ?? 'A trip',
    tokens: (t?.tokens ?? null) as unknown,
    name: g.plan.name ?? null,
    date: g.onDate,
    nights: g.plan.nights ?? null,
    /** The town alone, for the link's words (#1198): never where to meet */
    town: await planTown(stops.map(s => s.product)),
    stops: stops.map(s => ({ product: s.product, time: s.time, label: s.label, date: s.date, day: s.day, transfer: s.transfer, place: null, amountPesewas: null, unitPricePesewas: null, units: null, unitLabel: null, availability: null, startTimes: [], fullTimes: [] }))
  }
}

export interface OrganiserTrip { code: string, title: string, stops: string, date: string, nights: number | null, tokens: unknown, theme: string, places: number, taken: number, left: number, until: string, state: OpenState, listed: boolean, price: OpenPrice }
/** An organiser's trips from today on. For their page: only the listed ones people can still ask about (open or full); for themselves, all they opened */
export async function organiserTrips(o: OrganiserRow, forThem: boolean): Promise<OrganiserTrip[]> {
  const db = getAdminDB()
  const live = isLive(o, await organisersOn())
  const rows = await tripRows(db, and(eq(groupPlan.organiserId, o.id), gte(groupPlan.endsOn, today()), forThem ? undefined : LISTED()))
  const all = await Promise.all(rows.map(r => tripOf(db, r, live)))
  return forThem ? all : all.filter(joinable)
}

/** Shown to strangers: the organiser put it on their page and joining is on */
const LISTED = () => and(eq(groupPlan.openListed, true), eq(groupPlan.openNow, true))
/** What someone can still ask about: a full trip opens again when a place does */
const joinable = (t: Pick<OrganiserTrip, 'state'>) => t.state === 'open' || t.state === 'full'
const TRIPS_SHOWN = 50
/** The way there isn't what a trip is about */
const NOT_A_STOP = /transfer|bus|pick-?up|airport/i
const tripRows = (db: Db, where: SQL | undefined) => db.select({ g: groupPlan, occasion: theme.name, tokens: theme.tokens }).from(groupPlan).leftJoin(theme, eq(theme.slug, groupPlan.themeSlug))
  .where(and(isNotNull(groupPlan.openedAt), isNull(groupPlan.forgottenAt), where)).orderBy(asc(groupPlan.onDate), asc(groupPlan.id)).limit(TRIPS_SHOWN)
async function tripOf(db: Db, { g, occasion, tokens }: Awaited<ReturnType<typeof tripRows>>[number], live: boolean): Promise<OrganiserTrip> {
  const [s, price] = await Promise.all([stateOf(db, g, live), openPrice(g)])
  return {
    code: g.code, theme: g.themeSlug, tokens, title: g.plan.name || occasion || 'A trip',
    stops: g.plan.stops.filter(x => !NOT_A_STOP.test(x.label)).map(x => x.label).slice(0, 3).join(', ') || g.plan.stops.map(x => x.label).slice(0, 2).join(', '),
    date: g.onDate, nights: g.plan.nights ?? null, places: g.openPlaces ?? 0, taken: s.named, left: s.left, until: g.openUntil && g.openUntil < g.onDate ? g.openUntil : g.onDate, state: s.state, listed: g.openListed, price
  }
}

/**
 * Every trip on a live organiser's page that someone can still ask about,
 * soonest first, for `/api/v1/trips` (#1066). Closed and booked ones are left
 * out before the 50 are counted. What was worked out for a plan as it stands
 * is kept a minute; whose page is open is asked each time. What an organiser
 * typed goes no further than their page: the stops are our own names for
 * them, and a title with a link or a number in it gives way to the occasion's.
 */
export async function listedTrips() {
  const live = new Map((await publicOrganisers()).map(o => [o.id, o]))
  if (!live.size) return []
  const db = getAdminDB()
  const rows = await tripRows(db, and(inArray(groupPlan.organiserId, [...live.keys()]), gte(groupPlan.onDate, today()), LISTED(), ne(theme.status, 'hidden'),
    or(isNull(groupPlan.openUntil), gte(groupPlan.openUntil, today())),
    sql`not exists (select 1 from booking b where b.group_plan_id = ${groupPlan.id} and ${heldOrBooked(sql`b`)})`))
  const slugs = [...new Set(rows.flatMap(r => r.g.plan.stops.map(x => x.product)))]
  const names = new Map(slugs.length ? (await db.select({ slug: product.slug, name: product.name }).from(product).where(and(inArray(product.slug, slugs), eq(product.status, 'published')))).map(p => [p.slug, p.name]) : [])
  const all = []
  // A few at a time: each asks the quote engine
  for (let i = 0; i < rows.length; i += 5) {
    all.push(...await Promise.all(rows.slice(i, i + 5).map(async (r) => {
      const o = live.get(r.g.organiserId!)!
      const stops = r.g.plan.stops.flatMap(x => names.has(x.product) && !NOT_A_STOP.test(x.label) ? [names.get(x.product)!] : [])
      return { ...await keptTrip(db, r), title: organiserLine(r.g.plan.name) || r.occasion || 'A trip', stops: [...new Set(stops)].slice(0, 3), occasion: r.occasion, organiser: { name: o.name, slug: o.slug } }
    })))
  }
  return all.filter(joinable)
}
const trips = new Map<string, { at: number, trip: Promise<OrganiserTrip> }>()
function keptTrip(db: Db, r: Parameters<typeof tripOf>[1]): Promise<OrganiserTrip> {
  // Who joins or leaves, and every change to its places, moves the version
  const key = `${r.g.id}:${r.g.version}:${r.g.planRev}`
  const had = trips.get(key)
  if (had && Date.now() - had.at < PRICE_KEPT_MS) return had.trip
  if (trips.size > 500) trips.clear()
  const trip = tripOf(db, r, true)
  trips.set(key, { at: Date.now(), trip })
  trip.catch(() => trips.delete(key))
  return trip
}

/* ----- Joining ----- */

export interface JoinParty { names: string[], sharePhone: boolean }
/** Who comes with them, from the join request: first names only */
export function partyOf(body: unknown, rules: OrganiserRules): JoinParty {
  const b = (body ?? {}) as { with?: unknown, sharePhone?: unknown }
  const raw = Array.isArray(b.with) ? b.with : []
  if (raw.length + 1 > rules.placesEach) throw refuse(400, rules.placesEach === 1 ? 'Each person takes their own place on this trip.' : `One person can take up to ${rules.placesEach} places. Ask the others to join themselves.`)
  const names = raw.map(cleanFirstName)
  if (names.some(n => !n)) throw refuse(400, 'Give the first name of everyone with you (up to 30 letters).')
  return { names: names as string[], sharePhone: b.sharePhone === true }
}

/** Before anything is spent (a code, a lock): is there room for them? `live` is what the locked check needs, read outside it */
export async function mayJoin(g: GroupRow, people: number): Promise<{ live: boolean }> {
  const { live } = await organiserOfPlan(g)
  await checkRoom(getAdminDB(), g, live, people)
  return { live }
}
/** 409, with why, unless `people` more fit now. Under the plan's lock it is the last word: a pause made meanwhile is read again there */
export async function checkRoom(db: Db | Tx, g: Pick<GroupRow, 'id' | 'organiserId' | 'openNow' | 'openPlaces' | 'openUntil' | 'onDate'>, live: boolean, people: number) {
  if (live) live = (await db.execute(sql`select 1 from organiser_profile where organization_id = ${g.organiserId}::uuid and paused_at is null`)).rows.length > 0
  const s = await stateOf(db, g, live)
  if (s.state !== 'open') throw refuse(409, CLOSED_WORDS[s.state], { open: s.state, left: s.left })
  const short = placesProblem(people, s.left)
  if (short) throw refuse(409, short, { open: 'open', left: s.left })
}
/** The plan's row as `checkRoom` reads it, once the caller has locked it */
export async function lockedTrip(tx: Tx, groupId: string) {
  const [g] = await tx.select({ id: groupPlan.id, openedAt: groupPlan.openedAt, organiserId: groupPlan.organiserId, openNow: groupPlan.openNow, openPlaces: groupPlan.openPlaces, openUntil: groupPlan.openUntil, onDate: groupPlan.onDate }).from(groupPlan).where(eq(groupPlan.id, groupId)).for('update')
  return g ?? null
}
/** Someone already in adds a name, or puts themselves back: as joining, unless they organise it, who may until its places are full */
export async function mayAdd(g: GroupRow, me: MemberRow): Promise<((tx: Tx, mineSoFar: number) => Promise<void>) | null> {
  if (!g.openedAt) return null
  const [{ live }, rules] = await Promise.all([organiserOfPlan(g), rulesNow(ORGANISER_RULES)])
  return async (tx, mineSoFar) => {
    const now = await lockedTrip(tx, g.id)
    if (!now) return
    if (me.role === 'organiser') {
      if (!live) throw refuse(409, CLOSED_WORDS.paused, { open: 'paused' })
      if (now.openNow && now.openPlaces && await namedOn(tx, g.id) >= now.openPlaces) throw refuse(409, `All ${now.openPlaces} places are taken. Give the trip more places first.`)
      return
    }
    await checkRoom(tx, now, live, 1)
    if (mineSoFar >= rules.placesEach) throw refuse(409, `One person can take up to ${rules.placesEach} places. Ask the others to join themselves.`)
  }
}

/* ----- The organiser's own controls ----- */

/** Two keys: signed in as the trip's organiser, and the plan's own key of the member who opened it (or, before that, of one who organises it). Someone who left has only the first */
export function ownsTrip(g: Pick<GroupRow, 'organiserId' | 'openedBy'>, org: Pick<OrganiserRow, 'id'>, me: Pick<MemberRow, 'id' | 'role'> | null): boolean {
  if (me?.role !== 'organiser') return false
  return g.organiserId ? g.organiserId === org.id && g.openedBy === me.id : true
}

export async function tripSettings(g: GroupRow) {
  const [rules, group, named, booked] = await Promise.all([rulesNow(ORGANISER_RULES), rulesNow(GROUP_RULES), namedOn(getAdminDB(), g.id), linkedBooking(getAdminDB(), g.id)])
  const max = Math.min(rules.groupMax, group.rosterMax, group.membersMax)
  return {
    now: g.openNow, opened: !!g.openedAt, listed: g.openListed, named, max, booked,
    places: g.openPlaces ?? Math.min(max, Math.max(g.plan.guests, named)),
    until: g.openUntil ?? closesOn(g.onDate, rules.closeDaysBefore, today()),
    firstDay: g.onDate, today: today(), surprise: !!g.surprise
  }
}

/**
 * Opens a trip to join, changes its places or last day, or closes it. The
 * names already on it always keep their place. The plan's group size follows:
 * every place while it is open, so the price people read is the one the group
 * would book at, and the people who are in once it is closed.
 */
export async function setTrip(g: GroupRow, org: OrganiserRow, me: MemberRow, userId: string, want: { open: boolean, places: number, until: string, listed: boolean }) {
  const s = await tripSettings(g)
  const rules = await rulesNow(ORGANISER_RULES)
  const opened = await getAdminDB().transaction(async (tx) => {
    // One at a time for an organiser, so two trips opened at once can't both be the last allowed
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`organiser-trips:${org.id}`}))`)
    const [now] = await tx.select().from(groupPlan).where(eq(groupPlan.id, g.id)).for('update')
    if (!now || now.forgottenAt || (now.organiserId && now.organiserId !== org.id)) throw refuse(404, 'This plan isn\'t here any more')
    const people = await rosterOf(tx, g.id)
    const sized = async (guests: number) => {
      if (guests === now.plan.guests) return {}
      const next = applyRoster({ ...now.plan, guests }, people, await staysAmong(tx, now.plan.stops.map(x => x.product)))
      // A stop that would be left with nobody keeps the size as it was. An open planner is out of date either way
      return 'error' in next ? {} : { plan: next.plan as GroupPlanBody, planRev: sql`${groupPlan.planRev} + 1` }
    }
    if (!want.open) {
      const booked = await linkedBooking(tx, g.id)
      await tx.update(groupPlan).set({ openNow: false, openListed: want.listed, ...(now.openNow && !booked && people.length ? await sized(people.length) : {}) }).where(eq(groupPlan.id, g.id))
      await bump(tx as unknown as Db, g.id)
      return []
    }
    if (now.surprise) throw refuse(409, 'A surprise can\'t be open to join. Turn the surprise off first.')
    if (await linkedBooking(tx, g.id)) throw refuse(409, 'It\'s booked, or being booked, so the group is set.')
    const problem = openProblem(want, { named: people.length, firstDay: now.onDate, max: s.max }, today())
    if (problem) throw refuse(400, problem)
    const others = await tx.$count(groupPlan, and(eq(groupPlan.organiserId, org.id), eq(groupPlan.openNow, true), gte(groupPlan.onDate, today()), sql`${groupPlan.id} <> ${g.id}`))
    if (others >= rules.tripsOpen) throw refuse(409, `You have ${others} trips open, the most you can. Close one first.`)
    await tx.update(groupPlan).set({ organiserId: org.id, openedBy: me.id, openedAt: now.openedAt ?? new Date(), openNow: true, openPlaces: want.places, openUntil: want.until, openListed: want.listed, joinBy: 'link', ...await sized(want.places) }).where(eq(groupPlan.id, g.id))
    await bump(tx as unknown as Db, g.id)
    // A trip people take places on asks nobody to wait (#1130): whoever did is told they can take one
    return await openedUp(tx as never, g.id)
  })
  for (const id of opened) await tellOpened(g.id, id)
  await trace({ action: want.open ? (g.openNow ? 'organiser.trip_changed' : 'organiser.trip_opened') : 'organiser.trip_closed', userId, subject: { type: 'organization', id: org.id }, facts: { group: g.id, ...(want.open ? { guests: want.places, deadline: want.until } : {}) } })
}

/** The numbers travellers chose to share with this organiser (D417), until some days after the trip. Audited with a count, never the numbers */
export async function sharedNumbers(g: GroupRow, org: OrganiserRow, userId: string) {
  const { numbersDays } = await rulesNow(ORGANISER_RULES)
  if (g.organiserId !== org.id) throw refuse(404, 'This plan isn\'t here any more')
  if (Date.parse(`${today()}T00:00:00Z`) > Date.parse(`${g.endsOn}T00:00:00Z`) + numbersDays * 86_400_000) throw refuse(410, 'The trip is over, so I\'ve put the numbers away.')
  const rows = await getAdminDB().select({ firstName: groupMember.firstName, phone: groupMember.phone }).from(groupMember)
    .where(and(eq(groupMember.groupId, g.id), eq(groupMember.sharePhone, true), isNull(groupMember.leftAt), isNotNull(groupMember.phone), inArray(groupMember.role, ['member', 'organiser']))).orderBy(asc(groupMember.firstName))
  // Kept before they are given: a look that can't be recorded gives nothing
  await trace({ action: 'organiser.numbers_read', userId, subject: { type: 'organization', id: org.id }, facts: { group: g.id, phones: rows.length } }, getAdminDB() as never)
  return rows
}
