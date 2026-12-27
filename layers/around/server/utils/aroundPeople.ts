import { and, asc, eq, inArray, isNull, or, sql } from 'drizzle-orm'
import { aroundBlock, aroundPerson, aroundReport, booking, bookingLine, groupPlan, product, theme } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { contactHash } from '~~/server/utils/whatsapp'
import { nearestTown, TOWNS } from '../../../catalogue/app/lib/ghanaTowns'
import { siteEnv } from '../../../payments/server/utils/liveKeys'
import { isQuiet } from '../../../themes/shared/utils/occasions'
import { AROUND_STATUSES, daysSeen } from '../../shared/utils/around'
import { AROUND_HOST_RULES, type AroundRules } from '../../shared/utils/aroundRules'

/**
 * People around: who is around, and who is kept apart (#935, #982, D387,
 * D409). The tables (`aroundData.ts`) and the chat (`aroundChat.ts`) both
 * stand on this, so a guest who is hidden, blocked, cancelled or switched off
 * is gone from both by the same rule.
 */
export type Db = ReturnType<typeof getAdminDB>
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
export type PersonRow = typeof aroundPerson.$inferSelect
export const refuse = (statusCode: number, statusMessage: string) => createError({ statusCode, statusMessage })
export const today = () => new Date().toISOString().slice(0, 10)

/** The live branch counts as the live site even where its NUXT_SITE_ENV is missing: this one fails shut */
const isLive = (env = process.env) => siteEnv(env) === 'production' || env.RAILWAY_GIT_BRANCH === 'master'
/** Two settings on the live site: the switch, and that the lawyer has said yes (D387, D409). Staging and a laptop follow the switch */
export const aroundOpen = (rules: AroundRules, live = isLive()) => rules.open === 'on' && (rules.lawyer === 'yes' || !live)

/* ----- Whose trip it is ----- */

export interface Trip { id: string, code: string, status: string, onDate: string, nights: number | null, themeSlug: string, occasion: string, contactName: string, hostId: string, surprise: boolean, forgotten: boolean, /** The number or email it was booked with: one person's trips are one person. Never leaves the server */ contact: string, phone: string | null, email: string | null }
export const TRIP = { id: booking.id, phone: booking.contactPhone, email: booking.contactEmail, code: booking.code, status: booking.status, onDate: booking.onDate, nights: booking.nights, themeSlug: booking.themeSlug, occasion: sql<string>`coalesce(${theme.name}, '')`, contactName: booking.contactName, hostId: booking.organizationId, surprise: sql<boolean>`${groupPlan.surprise} is not null`, forgotten: sql<boolean>`${booking.forgottenAt} is not null`, contact: sql<string>`coalesce(${booking.contactPhone}, lower(${booking.contactEmail}), ${booking.id}::text)` }
export async function tripOf(bookingId: string): Promise<Trip | null> {
  const [t] = await getAdminDB().select(TRIP).from(booking).leftJoin(theme, eq(theme.id, booking.themeId)).leftJoin(groupPlan, eq(groupPlan.id, booking.groupPlanId)).where(eq(booking.id, bookingId)).limit(1)
  return t ?? null
}

export type NotOffered = 'off' | 'host' | 'quiet' | 'surprise' | 'booking' | 'over' | 'hidden' | 'kept_off'
/** Why this trip can't have it, or null. A surprise is left out because its guest of honour would be the one to find out */
export function notOffered(t: Trip, rules: AroundRules, hosts: Hosts, hidden: Hidden): NotOffered | null {
  if (!aroundOpen(rules)) return 'off'
  if (isQuiet(t.themeSlug)) return 'quiet'
  if (t.surprise) return 'surprise'
  if (t.forgotten || !AROUND_STATUSES.has(t.status)) return 'booking'
  if (daysSeen(t, 0).until < today()) return 'over'
  const away = hidden.of(t)
  if (away) return away
  return hosts.has(t.hostId) ? null : 'host'
}
/** The hosts who offer it. Read before any transaction: a second connection inside one can use up the pool */
export type Hosts = Set<string>
export async function hostsOffering(ids: string[]): Promise<Hosts> {
  const out: Hosts = new Set()
  for (const id of new Set(ids)) if ((await rulesNow(AROUND_HOST_RULES, id)).offered === 'on') out.add(id)
  return out
}

/**
 * The region of each trip, read each time so that a trip that changes takes
 * it along: where its first standing stop with a place is, a ride left out;
 * else where its host is. Left out when neither says.
 */
export async function regionsOf(trips: Array<Pick<Trip, 'id' | 'hostId'>>, db: Db | Tx = getAdminDB()): Promise<Map<string, string>> {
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
export const STANDING = ['held', 'accepted', 'quoted', 'requested']

/* ----- What others see ----- */

/** An occasion as a stranger reads it. One named after a town would say where they are staying, so it says less */
const occasionWords = (name: string) => !name || TOWNS.some(t => new RegExp(`\\b${t.name}\\b`, 'i').test(name)) ? 'A few days away' : name

export interface Seen { firstName: string, occasion: string, first: string, until: string, area: string }
export const seenAs = (p: Pick<PersonRow, 'firstName'>, t: Trip, area: string): Seen => {
  const d = daysSeen(t, 0)
  return { firstName: p.firstName, occasion: occasionWords(t.occasion), first: d.first, until: d.until, area }
}

/** Someone with it on, their trip still standing and their days open */
export interface Around { person: PersonRow, trip: Trip }
/** Everyone with it on, wherever they are; the hosts among them say who may be read further */
export const withItOn = (db: Db | Tx = getAdminDB()) => db.select({ person: aroundPerson, trip: TRIP }).from(aroundPerson).innerJoin(booking, eq(booking.id, aroundPerson.bookingId))
  .leftJoin(theme, eq(theme.id, booking.themeId)).leftJoin(groupPlan, eq(groupPlan.id, booking.groupPlanId))
  .where(and(isNull(aroundPerson.offAt), isNull(aroundPerson.forgottenAt), sql`${booking.onDate} + coalesce(${booking.nights}, 0) >= current_date`))
/** Everyone in a region who can be seen today, me included when I can be */
export async function everyoneIn(area: string, rules: AroundRules, hosts: Hosts, hidden: Hidden, db: Db | Tx = getAdminDB()): Promise<Around[]> {
  const on = (await withItOn(db)).filter(r => canSee(r, rules) && !notOffered(r.trip, rules, hosts, hidden))
  const regions = await regionsOf(on.map(r => r.trip), db)
  return on.filter(r => regions.get(r.trip.id) === area)
}
/** Their days are open: from the days they chose before the trip (never more than the setting's, now) until it ends */
export const canSee = (r: Around, rules: AroundRules) => {
  const d = daysSeen(r.trip, Math.min(r.person.daysBefore, rules.daysBefore))
  return d.from <= today() && today() <= d.until
}
/** Who has told this person not this time: from then on neither their other trips nor a new table brings the two together */
export async function saidNoTo(contact: string, db: Db | Tx = getAdminDB()): Promise<Set<string>> {
  const rows = (await db.execute(sql`
    select distinct coalesce(ob.contact_phone, lower(ob.contact_email), ob.id::text) as opener
    from around_ask a join around_person ap on ap.id = a.person_id join booking ab on ab.id = ap.booking_id
      join around_table t on t.id = a.table_id join around_person op on op.id = t.person_id join booking ob on ob.id = op.booking_id
    where a.answer = 'no' and coalesce(ab.contact_phone, lower(ab.contact_email), ab.id::text) = ${contact}`)).rows as Array<{ opener: string }>
  return new Set(rows.map(x => x.opener))
}

/* ----- Kept apart (#982, D409) ----- */

/**
 * The number and the email a trip was booked with, as keyed hashes. A block
 * and "kept off" are held by both, so neither a new trip by one of them alone
 * nor being forgotten undoes them (D409).
 */
export const keysOf = (t: Pick<Trip, 'phone' | 'email'>): string[] => [t.phone, t.email?.toLowerCase()].filter((c): c is string => !!c).map(c => contactHash(c))
/**
 * Whoever nobody may see: someone reported, until an admin has read the chat,
 * and someone an admin has kept off, on any trip of theirs.
 */
export interface Hidden { of: (t: Trip) => 'hidden' | 'kept_off' | null }
export async function hiddenPeople(db: Db | Tx = getAdminDB()): Promise<Hidden> {
  const rows = await db.select({ keys: aroundReport.aboutKeys, outcome: aroundReport.outcome }).from(aroundReport)
    .where(or(eq(aroundReport.outcome, 'off'), and(isNull(aroundReport.outcome), eq(aroundReport.hides, true))))
  const why = new Map<string, 'hidden' | 'kept_off'>()
  for (const r of rows) for (const k of r.keys) if (r.outcome === 'off' || !why.has(k)) why.set(k, r.outcome === 'off' ? 'kept_off' : 'hidden')
  return {
    of(t) {
      if (!why.size) return null
      const found = keysOf(t).map(k => why.get(k))
      return found.includes('kept_off') ? 'kept_off' : found.includes('hidden') ? 'hidden' : null
    }
  }
}
/** Whether either of two people has blocked the other, on any of their trips */
export type Apart = (a: Trip, b: Trip) => boolean
export async function blockedPairs(db: Db | Tx = getAdminDB()): Promise<Apart> {
  const rows = await db.select({ by: aroundBlock.byKeys, about: aroundBlock.aboutKeys }).from(aroundBlock)
  const pairs = new Set(rows.flatMap(r => r.by.flatMap(x => r.about.flatMap(y => [`${x} ${y}`, `${y} ${x}`]))))
  return (a, b) => pairs.size > 0 && keysOf(a).some(x => keysOf(b).some(y => pairs.has(`${x} ${y}`)))
}
