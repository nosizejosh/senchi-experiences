import { and, asc, eq, inArray, isNull, ne, or, sql } from 'drizzle-orm'
import { aroundAsk, aroundPerson, aroundTable, booking, bookingLine, groupPlan, organization, product, theme } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { readDepartures } from '../../../booking/server/utils/staySpace'
import { departureKey } from '../../../catalogue/shared/utils/quote'
import { nearestTown, TOWNS } from '../../../catalogue/app/lib/ghanaTowns'
import { siteEnv } from '../../../payments/server/utils/liveKeys'
import { planPath } from '../../../themes/shared/utils/occasionAddress'
import { isQuiet } from '../../../themes/shared/utils/occasions'
import { aboutPesewas, ADULT_VERSION, AROUND_STATUSES, aroundName, canBeTable, dayPart, daysSeen, firstOf, isUp, meets, notOver, otherPeople, shownCount, stillTime, upFor, UPS, type DayPart, type UpKey } from '../../shared/utils/around'
import { AROUND_HOST_RULES, AROUND_RULES, type AroundRules } from '../../shared/utils/aroundRules'

/**
 * People around (#935, D384, D387), slice 1: turning it on, what others are
 * up for, and open tables. Everything one guest is given about another is
 * `seenAs()` and `card()`: a first name, an occasion, days and a region;
 * before a yes, the kind of thing, the day and about what it costs (D388);
 * a thing, a time, a partner and a price. Never a booking, a number, a stay,
 * a town of theirs or a list of people.
 */
type Db = ReturnType<typeof getAdminDB>
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
type PersonRow = typeof aroundPerson.$inferSelect
const refuse = (statusCode: number, statusMessage: string) => createError({ statusCode, statusMessage })
const today = () => new Date().toISOString().slice(0, 10)

/**
 * Slice 2 (chat, block, report and the reading queue) turns this on. Until
 * then nobody could report anyone, so the live site keeps it off whatever
 * System says (D384, D387); staging and a laptop follow the switch.
 */
const REPORTS_BUILT = false
/** The live branch counts as the live site even where its NUXT_SITE_ENV is missing: this one fails shut */
const isLive = (env = process.env) => siteEnv(env) === 'production' || env.RAILWAY_GIT_BRANCH === 'master'
export const aroundOpen = (rules: AroundRules, live = isLive()) => rules.open === 'on' && (REPORTS_BUILT || !live)

/* ----- Whose trip it is ----- */

interface Trip { id: string, code: string, status: string, onDate: string, nights: number | null, themeSlug: string, occasion: string, contactName: string, hostId: string, surprise: boolean, forgotten: boolean, /** The number or email it was booked with: one person's trips are one person. Never leaves the server */ contact: string }
const TRIP = { id: booking.id, code: booking.code, status: booking.status, onDate: booking.onDate, nights: booking.nights, themeSlug: booking.themeSlug, occasion: sql<string>`coalesce(${theme.name}, '')`, contactName: booking.contactName, hostId: booking.organizationId, surprise: sql<boolean>`${groupPlan.surprise} is not null`, forgotten: sql<boolean>`${booking.forgottenAt} is not null`, contact: sql<string>`coalesce(${booking.contactPhone}, lower(${booking.contactEmail}), ${booking.id}::text)` }
async function tripOf(bookingId: string): Promise<Trip | null> {
  const [t] = await getAdminDB().select(TRIP).from(booking).leftJoin(theme, eq(theme.id, booking.themeId)).leftJoin(groupPlan, eq(groupPlan.id, booking.groupPlanId)).where(eq(booking.id, bookingId)).limit(1)
  return t ?? null
}

export type NotOffered = 'off' | 'host' | 'quiet' | 'surprise' | 'booking' | 'over'
/** Why this trip can't have it, or null. A surprise is left out because its guest of honour would be the one to find out */
function notOffered(t: Trip, rules: AroundRules, hosts: Hosts): NotOffered | null {
  if (!aroundOpen(rules)) return 'off'
  if (isQuiet(t.themeSlug)) return 'quiet'
  if (t.surprise) return 'surprise'
  if (t.forgotten || !AROUND_STATUSES.has(t.status)) return 'booking'
  if (daysSeen(t, 0).until < today()) return 'over'
  return hosts.has(t.hostId) ? null : 'host'
}
/** The hosts who offer it. Read before any transaction: a second connection inside one can use up the pool */
type Hosts = Set<string>
async function hostsOffering(ids: string[]): Promise<Hosts> {
  const out: Hosts = new Set()
  for (const id of new Set(ids)) if ((await rulesNow(AROUND_HOST_RULES, id)).offered === 'on') out.add(id)
  return out
}

/**
 * The region of each trip, read each time so that a trip that changes takes
 * it along: where its first standing stop with a place is, a ride left out;
 * else where its host is. Left out when neither says.
 */
async function regionsOf(trips: Array<Pick<Trip, 'id' | 'hostId'>>, db: Db | Tx = getAdminDB()): Promise<Map<string, string>> {
  if (!trips.length) return new Map()
  const region = (p: { lat: number | null, lng: number | null }) => nearestTown({ lat: p.lat!, lng: p.lng! }, 200)?.town.region
  const located = sql`${product.lat} is not null and ${product.lng} is not null and ${product.kind} <> 'transfer'`
  const stops = await db.select({ of: bookingLine.bookingId, lat: product.lat, lng: product.lng }).from(bookingLine).innerJoin(product, eq(product.id, bookingLine.productId))
    .where(and(inArray(bookingLine.bookingId, trips.map(t => t.id)), inArray(bookingLine.status, STANDING), located)).orderBy(asc(bookingLine.onDate), asc(bookingLine.sortOrder))
  const hosts = await db.select({ of: product.organizationId, lat: product.lat, lng: product.lng }).from(product).where(and(inArray(product.organizationId, trips.map(t => t.hostId)), eq(product.organizationId, product.supplierOrganizationId), located)).orderBy(asc(product.slug))
  const out = new Map<string, string>()
  for (const t of trips) {
    const at = stops.find(x => x.of === t.id) ?? hosts.find(x => x.of === t.hostId)
    const name = at && region(at)
    if (name) out.set(t.id, name)
  }
  return out
}
/** A stop that is still on the trip */
const STANDING = ['held', 'accepted', 'quoted', 'requested']

/* ----- What others see ----- */

/** An occasion as a stranger reads it. One named after a town would say where they are staying, so it says less */
const occasionWords = (name: string) => !name || TOWNS.some(t => new RegExp(`\\b${t.name}\\b`, 'i').test(name)) ? 'A few days away' : name

export interface Seen { firstName: string, occasion: string, first: string, until: string, area: string }
const seenAs = (p: Pick<PersonRow, 'firstName'>, t: Trip, area: string): Seen => {
  const d = daysSeen(t, 0)
  return { firstName: p.firstName, occasion: occasionWords(t.occasion), first: d.first, until: d.until, area }
}

/** Someone with it on, their trip still standing and their days open */
interface Around { person: PersonRow, trip: Trip }
/** Everyone with it on, wherever they are; the hosts among them say who may be read further */
const withItOn = (db: Db | Tx = getAdminDB()) => db.select({ person: aroundPerson, trip: TRIP }).from(aroundPerson).innerJoin(booking, eq(booking.id, aroundPerson.bookingId))
  .leftJoin(theme, eq(theme.id, booking.themeId)).leftJoin(groupPlan, eq(groupPlan.id, booking.groupPlanId))
  .where(and(isNull(aroundPerson.offAt), isNull(aroundPerson.forgottenAt), sql`${booking.onDate} + coalesce(${booking.nights}, 0) >= current_date`))
/** Everyone in a region who can be seen today, me included when I can be */
async function everyoneIn(area: string, rules: AroundRules, hosts: Hosts, db: Db | Tx = getAdminDB()): Promise<Around[]> {
  const on = (await withItOn(db)).filter(r => canSee(r, rules) && !notOffered(r.trip, rules, hosts))
  const regions = await regionsOf(on.map(r => r.trip), db)
  return on.filter(r => regions.get(r.trip.id) === area)
}
/** Their days are open: from the days they chose before the trip (never more than the setting's, now) until it ends */
const canSee = (r: Around, rules: AroundRules) => {
  const d = daysSeen(r.trip, Math.min(r.person.daysBefore, rules.daysBefore))
  return d.from <= today() && today() <= d.until
}
/** Who has told this person not this time: from then on neither their other trips nor a new table brings the two together */
async function saidNoTo(contact: string, db: Db | Tx = getAdminDB()): Promise<Set<string>> {
  const rows = (await db.execute(sql`
    select distinct coalesce(ob.contact_phone, lower(ob.contact_email), ob.id::text) as opener
    from around_ask a join around_person ap on ap.id = a.person_id join booking ab on ab.id = ap.booking_id
      join around_table t on t.id = a.table_id join around_person op on op.id = t.person_id join booking ob on ob.id = op.booking_id
    where a.answer = 'no' and coalesce(ab.contact_phone, lower(ab.contact_email), ab.id::text) = ${contact}`)).rows as Array<{ opener: string }>
  return new Set(rows.map(x => x.opener))
}

/** A table. `told` is what only its own people are: whoever opened it, and whoever they said yes to (D388) */
export interface TableCard { id: string, up: UpKey, kind: string, date: string, part: DayPart, startedBy: string, occasion: string, aboutPesewas: number, seats: number, left: number, told: { what: string, partner: string, time: string, pricePesewas: number } | null }
export interface MyTable extends TableCard { asks: Array<{ id: string, who: Seen, answer: 'yes' | null }> }
export interface MyAsk { id: string, /** What they asked about, whatever became of it: its name only if they were told it */ what: string, table: TableCard | null, /** The day has changed since they asked */ moved: boolean, answer: 'yes' | 'no' | null, /** Only after a yes */ meet: { point: string | null, lat: number | null, lng: number | null, book: string } | null }
export interface AroundView {
  code: string
  /** Why it isn't here; null when it is */
  why: NotOffered | null
  on: boolean
  /** Turned on by me, though it may not show now (a switch is off): turning it off still works */
  mine: boolean
  /** What others see of me: as it is, or as it would be */
  me: Seen & { ups: UpKey[], from: string, daysBefore: number, /** Others can see me today */ open: boolean }
  rules: { daysBefore: number, picks: number, seats: number }
  /** Whether I may open one more */
  mayOpen: boolean
  ups: Array<{ key: UpKey, label: string, count: number | null, tables: TableCard[] }>
  myTables: MyTable[]
  myAsks: MyAsk[]
  /** My own stops that can be a table, and what each is most likely for */
  stops: Array<{ id: string, what: string, partner: string, date: string, time: string, up: UpKey }>
}

const LINE = { id: bookingLine.id, bookingId: bookingLine.bookingId, status: bookingLine.status, onDate: bookingLine.onDate, startTime: bookingLine.startTime, productId: product.id, slug: product.slug, what: product.name, kind: product.kind, priceBasis: product.priceBasis, minGuests: product.minGuests, noticeHours: product.noticeHours, pricePesewas: product.guestPricePesewas, supplierId: product.supplierOrganizationId, hostId: product.organizationId, staysThere: sql<boolean>`exists (select 1 from booking_line s join product sp on sp.id = s.product_id where s.booking_id = ${bookingLine.bookingId} and sp.kind = 'stay_night' and sp.supplier_organization_id = ${product.supplierOrganizationId})`, published: sql<boolean>`${product.status} = 'published'`, meetingPoint: product.meetingPoint, lat: product.lat, lng: product.lng, partner: organization.name }
const lines = (db: Db | Tx) => db.select(LINE).from(bookingLine).innerJoin(product, eq(product.id, bookingLine.productId)).innerJoin(organization, eq(organization.id, product.supplierOrganizationId)).$dynamic()
type Line = Awaited<ReturnType<typeof lines>>[number]
/** The stop still stands and can have a seat beside it */
const holds = (l: Line) => ['held', 'accepted', 'quoted'].includes(l.status) && canBeTable(l)
const kindOf = (up: string) => UPS.find(u => u.key === up)?.label ?? 'A table'
const card = (t: { id: string, up: string, seats: number }, l: Line, by: Around, area: string, yes: number, free: number, tell: boolean): TableCard => {
  const who = seenAs(by.person, by.trip, area)
  return {
    id: t.id,
    up: t.up as UpKey,
    kind: kindOf(t.up),
    date: l.onDate,
    part: dayPart(l.startTime),
    startedBy: who.firstName,
    occasion: who.occasion,
    aboutPesewas: aboutPesewas(l.pricePesewas!),
    seats: t.seats,
    // A stranger isn't told how full the partner is: that would match it to one departure
    left: Math.max(0, tell ? Math.min(t.seats - yes, free) : t.seats - yes),
    told: tell ? { what: l.what, partner: l.partner, time: l.startTime, pricePesewas: l.pricePesewas! } : null
  }
}

/** Never sorted by the time itself: the order would give it away */
const PARTS: DayPart[] = ['morning', 'afternoon', 'evening']
/** An id nobody has: an empty list would make the query invalid */
const NOBODY = '00000000-0000-0000-0000-000000000000'

/** What a guest sees. Nothing of anyone else until they have it on and their own days are open */
export async function aroundView(bookingId: string): Promise<AroundView> {
  const db = getAdminDB()
  const trip = await tripOf(bookingId)
  if (!trip) throw refuse(404, 'Booking not found')
  const rules = await rulesNow(AROUND_RULES)
  const [person] = await db.select().from(aroundPerson).where(eq(aroundPerson.bookingId, bookingId)).limit(1)
  const why = notOffered(trip, rules, await hostsOffering([trip.hostId]))
  const area = (await regionsOf([trip])).get(trip.id) ?? null
  const mineOn = !!person && !person.offAt && !person.forgottenAt
  const on = !why && !!area && mineOn
  const daysBefore = Math.min(person?.daysBefore ?? rules.daysBefore, rules.daysBefore)
  const days = daysSeen(trip, daysBefore)
  const self = { firstName: person?.firstName || firstOf(trip.contactName) }
  const open = on && canSee({ person, trip }, rules)
  const view: AroundView = {
    code: trip.code,
    why: why ?? (area ? null : 'booking'),
    on,
    mine: mineOn,
    me: { ...seenAs(self, trip, area ?? ''), ups: (person?.ups ?? []).filter(isUp), from: days.from, daysBefore, open },
    rules: { daysBefore: rules.daysBefore, picks: rules.picks, seats: rules.seats },
    mayOpen: false,
    ups: UPS.map(u => ({ key: u.key, label: u.label, count: null, tables: [] })),
    myTables: [],
    myAsks: [],
    stops: []
  }
  if (!on || !person || !area) return view

  const everyone = await everyoneIn(area, rules, await hostsOffering((await withItOn()).map(r => r.trip.hostId)))
  const byId = new Map(everyone.map(e => [e.person.id, e]))
  // My own tables and asks stay on my page before my days open; other people don't
  byId.set(person.id, { person, trip })
  const mine = daysSeen(trip, 0)
  const others = open ? everyone.filter(e => e.trip.contact !== trip.contact && meets(daysSeen(e.trip, 0), mine)) : []
  for (const u of view.ups) u.count = shownCount(otherPeople(others.filter(e => (e.person.ups as string[]).includes(u.key)).map(e => e.trip.contact), trip.contact), rules.countFrom)

  const now = Date.now()
  const myAsks = await db.select().from(aroundAsk).where(and(eq(aroundAsk.personId, person.id), isNull(aroundAsk.withdrawnAt))).orderBy(asc(aroundAsk.createdAt))
  // The tables people here have open, and any I asked at, whatever became of them
  const tables = await db.select().from(aroundTable).where(or(and(inArray(aroundTable.personId, [...byId.keys()]), isNull(aroundTable.closedAt)), inArray(aroundTable.id, [NOBODY, ...myAsks.map(a => a.tableId)])))
  const theirLines = new Map((tables.length ? await lines(db).where(inArray(bookingLine.id, tables.map(t => t.lineId))) : []).map(l => [l.id, l]))
  const standing = tables.filter(t => !t.closedAt && byId.has(t.personId))
  const asks = standing.length ? await db.select().from(aroundAsk).where(and(inArray(aroundAsk.tableId, standing.map(t => t.id)), isNull(aroundAsk.withdrawnAt))).orderBy(asc(aroundAsk.createdAt)) : []
  const free = await placesLeft([...theirLines.values()])
  // A seat is taken by someone who still has it on: a cancelled trip gives it back
  const yesOf = (id: string) => asks.filter(a => a.tableId === id && a.answer === 'yes' && byId.has(a.personId)).length
  const toldTo = new Set(myAsks.filter(a => a.answer === 'yes').map(a => a.tableId))
  const cards = new Map(standing.flatMap((t) => {
    const l = theirLines.get(t.lineId)
    return l && holds(l) && notOver(l, now) ? [[t.id, { t, l, card: card(t, l, byId.get(t.personId)!, area, yesOf(t.id), free(l), t.personId === person.id || toldTo.has(t.id)) }] as const] : []
  }))

  const asked = new Set(myAsks.map(a => a.tableId))
  const no = await saidNoTo(trip.contact)
  for (const { t, l, card: c } of cards.values()) {
    if (t.personId === person.id) view.myTables.push({ ...c, asks: asks.filter(a => a.tableId === t.id && a.answer !== 'no' && byId.has(a.personId)).map((a) => { const w = byId.get(a.personId)!; return { id: a.id, who: seenAs(w.person, w.trip, area), answer: a.answer as 'yes' | null } }) })
    else if (!asked.has(t.id) && c.left > 0 && free(l) > 0 && others.some(o => o.person.id === t.personId && !no.has(o.trip.contact)) && l.onDate >= mine.first && l.onDate <= mine.until && stillTime(l, now)) view.ups.find(u => u.key === t.up)?.tables.push(c)
  }
  for (const u of view.ups) u.tables.sort((a, b) => a.date.localeCompare(b.date) || PARTS.indexOf(a.part) - PARTS.indexOf(b.part) || a.id.localeCompare(b.id))
  view.myAsks = myAsks.map((a) => {
    const c = cards.get(a.tableId)
    const t = tables.find(x => x.id === a.tableId)
    const l = theirLines.get(t?.lineId ?? '')
    return {
      id: a.id,
      what: a.answer === 'yes' && l ? l.what : kindOf(t?.up ?? ''),
      // After a no, nothing more of it
      table: a.answer === 'no' ? null : c?.card ?? null,
      moved: a.answer !== 'no' && !!c && c.l.onDate !== a.forDate,
      answer: a.answer as 'yes' | 'no' | null,
      meet: a.answer === 'yes' && c ? { point: c.l.meetingPoint, lat: c.l.lat, lng: c.l.lng, book: `${planPath(trip.themeSlug)}?with=${c.l.slug}&date=${c.l.onDate}&guests=1` } : null
    }
  })
  view.stops = (await openable(trip.id, db, now)).filter(l => !standing.some(t => t.lineId === l.id)).map(l => ({ id: l.id, what: l.what, partner: l.partner, date: l.onDate, time: l.startTime, up: upFor({ kind: l.kind, label: l.what }) }))
  view.mayOpen = view.myTables.length < rules.tables
  return view
}

/** My stops that can be a table and could still be booked by someone else */
const openable = async (bookingId: string, db: Db | Tx, now: number) => (await lines(db).where(eq(bookingLine.bookingId, bookingId)).orderBy(asc(bookingLine.onDate), asc(bookingLine.startTime))).filter(l => holds(l) && stillTime(l, now))

/** Places a partner still has at a stop's time; a departure with no slot made yet counts as plenty */
async function placesLeft(all: Line[], db: Db | Tx = getAdminDB()): Promise<(l: Line) => number> {
  if (!all.length) return () => 0
  const dates = all.map(l => l.onDate).sort()
  const left = await readDepartures(db as never, [...new Set(all.map(l => l.productId))], dates[0]!, dates.at(-1)!)
  return l => left.get(l.productId)?.[departureKey(l.onDate, l.startTime)] ?? Infinity
}

/* ----- What a guest does ----- */

export type AroundAct =
  | { do: 'on', adult: string, firstName: string, ups: string[], daysBefore: number }
  | { do: 'ups', ups: string[] }
  | { do: 'off' }
  | { do: 'open', stop: string, up: string, seats: number }
  | { do: 'close', table: string }
  | { do: 'ask', table: string }
  | { do: 'withdraw', ask: string }
  | { do: 'answer', ask: string, yes: boolean }

const picked = (ups: string[], most: number) => {
  const out = [...new Set(ups)].filter(isUp)
  if (!out.length) throw refuse(422, 'Pick at least one thing you\'re up for.')
  if (out.length > most) throw refuse(422, `Pick up to ${most}.`)
  return out
}

/**
 * One thing a guest does, under their own row's lock, then the table's: two
 * phones can't open the same stop twice, or both take the last seat.
 */
export async function aroundAct(bookingId: string, a: AroundAct): Promise<void> {
  const trip = await tripOf(bookingId)
  if (!trip) throw refuse(404, 'Booking not found')
  const rules = await rulesNow(AROUND_RULES)
  const why = notOffered(trip, rules, await hostsOffering([trip.hostId]))
  // Turning it off always works, whatever else has changed
  if (why && a.do !== 'off') throw refuse(409, why === 'off' ? 'People around is off for now.' : 'People around isn\'t on this trip.')
  const db = getAdminDB()
  if (a.do === 'on') {
    if (a.adult !== ADULT_VERSION) throw refuse(422, 'Say you\'re 18 or over first.')
    const firstName = aroundName(a.firstName)
    if (!firstName) throw refuse(422, 'Give a first name, letters only.')
    if (!(await regionsOf([trip])).has(trip.id)) throw refuse(409, 'People around isn\'t on this trip.')
    const it = { firstName, ups: picked(a.ups, rules.picks), daysBefore: Math.min(Math.max(0, Math.trunc(a.daysBefore)), rules.daysBefore), adultAt: new Date(), adultVersion: ADULT_VERSION, offAt: null }
    await db.insert(aroundPerson).values({ bookingId, ...it }).onConflictDoUpdate({ target: aroundPerson.bookingId, set: { ...it, updatedAt: new Date() }, setWhere: isNull(aroundPerson.forgottenAt) })
    return
  }
  // Both read before the transaction, so that nothing in it waits for a second connection
  const hosts = await hostsOffering([trip.hostId, ...(await withItOn()).map(r => r.trip.hostId)])
  const area = (await regionsOf([trip])).get(trip.id) ?? ''
  await db.transaction(async (tx) => {
    const [me] = await tx.select().from(aroundPerson).where(eq(aroundPerson.bookingId, bookingId)).for('update')
    if (!me || me.offAt || me.forgottenAt) {
      if (a.do === 'off') return
      throw refuse(409, 'Turn it on first.')
    }
    const now = new Date()
    switch (a.do) {
      case 'off':
        await tx.update(aroundPerson).set({ offAt: now }).where(eq(aroundPerson.id, me.id))
        await tx.update(aroundTable).set({ closedAt: now }).where(and(eq(aroundTable.personId, me.id), isNull(aroundTable.closedAt)))
        await tx.update(aroundAsk).set({ withdrawnAt: now }).where(and(eq(aroundAsk.personId, me.id), isNull(aroundAsk.withdrawnAt)))
        return
      case 'ups':
        await tx.update(aroundPerson).set({ ups: picked(a.ups, rules.picks) }).where(eq(aroundPerson.id, me.id))
        return
      case 'open': {
        if (!isUp(a.up)) throw refuse(422, 'Choose what it is for.')
        if (!Number.isInteger(a.seats) || a.seats < 1 || a.seats > rules.seats) throw refuse(422, `Offer 1 to ${rules.seats} seats.`)
        const mine = await openable(bookingId, tx, now.getTime())
        const stop = mine.find(l => l.id === a.stop)
        if (!stop) throw refuse(409, 'That stop can\'t be a table now.')
        const standing = (await tx.select({ lineId: aroundTable.lineId }).from(aroundTable).where(and(eq(aroundTable.personId, me.id), isNull(aroundTable.closedAt)))).map(t => t.lineId)
        if (standing.includes(stop.id)) throw refuse(409, 'You\'ve a table there already.')
        const live = standing.length ? (await lines(tx).where(inArray(bookingLine.id, standing))).filter(l => holds(l) && notOver(l, now.getTime())).length : 0
        if (live >= rules.tables) throw refuse(409, `You can have ${rules.tables} ${rules.tables === 1 ? 'table' : 'tables'} open at once.`)
        await tx.insert(aroundTable).values({ personId: me.id, lineId: stop.id, up: a.up, seats: a.seats })
        return
      }
      case 'close':
        if (!(await tx.update(aroundTable).set({ closedAt: now }).where(and(eq(aroundTable.id, a.table), eq(aroundTable.personId, me.id), isNull(aroundTable.closedAt))).returning({ id: aroundTable.id })).length) throw refuse(404, 'That table isn\'t open.')
        return
      case 'withdraw':
        if (!(await tx.update(aroundAsk).set({ withdrawnAt: now }).where(and(eq(aroundAsk.id, a.ask), eq(aroundAsk.personId, me.id), isNull(aroundAsk.withdrawnAt))).returning({ id: aroundAsk.id })).length) throw refuse(404, 'You haven\'t asked there.')
        return
      case 'ask': {
        const gone = refuse(409, 'That table has gone. Have a look at the others.')
        if (!canSee({ person: me, trip }, rules)) throw refuse(409, 'You can ask once your days are open.')
        const [t] = await tx.select().from(aroundTable).where(and(eq(aroundTable.id, a.table), isNull(aroundTable.closedAt), ne(aroundTable.personId, me.id))).for('update')
        if (!t) throw gone
        const everyone = await everyoneIn(area, rules, hosts, tx)
        const by = everyone.find(e => e.person.id === t.personId)
        const [l] = await lines(tx).where(eq(bookingLine.id, t.lineId))
        const mine = daysSeen(trip, 0)
        if (!by || by.trip.contact === trip.contact || !l || !holds(l) || !stillTime(l, now.getTime()) || l.onDate < mine.first || l.onDate > mine.until) throw gone
        // A no holds for whoever said it: not at their next table, nor from another of my trips
        if ((await saidNoTo(trip.contact, tx)).has(by.trip.contact)) throw refuse(409, 'You\'ve asked there already.')
        if (await taken(tx, t.id, everyone) >= t.seats || (await placesLeft([l], tx))(l) < 1) throw refuse(409, 'That table is full now.')
        const waiting = await tx.select({ id: aroundAsk.id, tableId: aroundAsk.tableId, answer: aroundAsk.answer, withdrawnAt: aroundAsk.withdrawnAt }).from(aroundAsk).where(eq(aroundAsk.personId, me.id))
        const had = waiting.find(x => x.tableId === t.id)
        if (had && !had.withdrawnAt) throw refuse(409, 'You\'ve asked there already.')
        if (waiting.filter(x => !x.answer && !x.withdrawnAt).length >= rules.asks) throw refuse(409, `You're waiting to hear from ${rules.asks} already. Take one back first.`)
        // Asking again after taking it back starts afresh: an old yes would let them in unasked
        if (had) await tx.update(aroundAsk).set({ withdrawnAt: null, forDate: l.onDate, answer: null, answeredAt: null, createdAt: now }).where(eq(aroundAsk.id, had.id))
        else await tx.insert(aroundAsk).values({ tableId: t.id, personId: me.id, forDate: l.onDate })
        return
      }
      case 'answer': {
        const gone = refuse(409, 'They\'ve changed their mind, or their trip has changed.')
        const [which] = await tx.select({ tableId: aroundAsk.tableId }).from(aroundAsk).where(eq(aroundAsk.id, a.ask))
        const [t] = which ? await tx.select().from(aroundTable).where(and(eq(aroundTable.id, which.tableId), eq(aroundTable.personId, me.id), isNull(aroundTable.closedAt))).for('update') : []
        if (!t) throw refuse(404, 'That isn\'t your table.')
        const [ask] = await tx.select().from(aroundAsk).where(and(eq(aroundAsk.id, a.ask), isNull(aroundAsk.withdrawnAt)))
        const everyone = await everyoneIn(area, rules, hosts, tx)
        if (!ask || !everyone.some(e => e.person.id === ask.personId)) throw gone
        // A yes stands: they may have booked on it. Closing the table is the way out
        if (ask.answer === 'yes' && !a.yes) throw refuse(409, 'You said yes already. Close the table if it\'s off.')
        if (a.yes && ask.answer !== 'yes' && await taken(tx, t.id, everyone) >= t.seats) throw refuse(409, 'Your table is full. Close it, or say not this time.')
        await tx.update(aroundAsk).set({ answer: a.yes ? 'yes' : 'no', answeredAt: now }).where(eq(aroundAsk.id, ask.id))
      }
    }
  })
}
/** Seats said yes to, by people who still have it on */
async function taken(tx: Tx, tableId: string, everyone: Around[]) {
  const yes = await tx.select({ personId: aroundAsk.personId }).from(aroundAsk).where(and(eq(aroundAsk.tableId, tableId), eq(aroundAsk.answer, 'yes'), isNull(aroundAsk.withdrawnAt)))
  return yes.filter(y => everyone.some(e => e.person.id === y.personId)).length
}

/* ----- The way in, and what is kept ----- */

/**
 * For the booking's page, which looks every few seconds: whether to offer it,
 * and how many wait for an answer. Null: nothing of it shows. It never throws,
 * since a guest who has just paid needs that page whatever happens here.
 */
export async function aroundOnBooking(bookingId: string): Promise<{ on: boolean, waiting: number } | null> {
  try {
    const rules = await rulesNow(AROUND_RULES)
    if (!aroundOpen(rules)) return null
    const trip = await tripOf(bookingId)
    if (!trip || notOffered(trip, rules, await hostsOffering([trip.hostId])) || !(await regionsOf([trip])).has(trip.id)) return null
    const [person] = await getAdminDB().select({ offAt: aroundPerson.offAt, forgottenAt: aroundPerson.forgottenAt }).from(aroundPerson).where(eq(aroundPerson.bookingId, bookingId)).limit(1)
    if (!person || person.offAt || person.forgottenAt) return { on: false, waiting: 0 }
    const v = await aroundView(bookingId)
    return { on: v.on, waiting: v.myTables.reduce((n, t) => n + t.asks.filter(a => !a.answer).length, 0) }
  }
  catch (err) {
    console.error('[around] Could not read it for a booking\'s page:', err)
    return null
  }
}
