import { createHmac } from 'node:crypto'
import { Buffer } from 'node:buffer'
import { eq, inArray, sql, type SQL } from 'drizzle-orm'
import { bookingLine, gate } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { trace } from '../../../activity/server/utils/trace'
import type { GateView } from '../../shared/utils/gate'
import { GATE_RULES } from '../../shared/utils/gateRules'
import { dropGatePhotos, gateKey, sameText } from './gatePhoto'
import { gateView } from './gates'

/**
 * A guest's own gate (#1307, D484): where the car finds them. It is a home,
 * so it is on no page and in no list. Its link is signed, is given only to
 * whoever says who drives that pick-up, on the day, and stops with the trip;
 * the night after, the gate is deleted.
 */
const seal = (id: string, onDate: string) => createHmac('sha256', gateKey('guest')).update(`${id}:${onDate}`).digest('base64url').slice(0, 22)
/** The ride's day is in the seal, so a trip that moves ends the link given for the day before */
export const guestGateToken = (id: string, onDate: string) => `${Buffer.from(id.replaceAll('-', ''), 'hex').toString('base64url')}.${seal(id, onDate)}`
export function readGuestToken(token: string): { id: string, fits: (onDate: string) => boolean } | null {
  const m = /^([\w-]{22})\.([\w-]{22})$/.exec(token)
  if (!m) return null
  const id = Buffer.from(m[1]!, 'base64url').toString('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5')
  return { id, fits: onDate => sameText(m[2]!, seal(id, onDate)) }
}

/** When the link stops: some hours past midnight at the end of the trip's last day (System → Planner), since a return ride takes them home then. It moves when the trip does */
export const guestGateEnds = (lastDate: string, hours: number) => new Date(Date.parse(`${lastDate}T00:00:00Z`) + 86_400_000 + hours * 3_600_000)

/** A ride a guest is fetched for: not one that waits at the airport for them */
const RIDE = sql`p.kind = 'transfer' and not p.airport_pickup and not p.airport_dropoff and l.stay_order_id is null and l.status in ('held', 'quoted', 'accepted') and b.status in ('awaiting_partner', 'confirmed', 'balance_due', 'paid', 'completed') and b.forgotten_at is null`
/** The trip's last day: a day out has none but its own, whatever its `nights` says; with a stay, the day they go home */
const LAST_DAY = sql`greatest(l.on_date, case when exists (select 1 from booking_line n join product np on np.id = n.product_id where n.booking_id = b.id and np.kind = 'stay_night' and n.status not in ('cancelled', 'declined')) then b.on_date + coalesce(b.nights, 0) else b.on_date end)`
export interface OwnRide { lineId: string, organizationId: string, label: string, onDate: string, /** The trip's last day */ lastDate: string, gateId: string | null }
async function rides(where: SQL): Promise<OwnRide[]> {
  return (await getAdminDB().execute(sql`
    select l.id as "lineId", b.organization_id as "organizationId", l.label, l.on_date::text as "onDate", (${LAST_DAY})::text as "lastDate", g.id as "gateId"
    from booking_line l join booking b on b.id = l.booking_id join product p on p.id = l.product_id left join gate g on g.booking_line_id = l.id
    where ${RIDE} and ${where} order by l.on_date, l.start_time, l.sort_order`)).rows as unknown as OwnRide[]
}
/** A booking's rides that are still to come, with the gate the guest has pinned for each */
export async function ridesToPin(bookingId: string, now = new Date()): Promise<Array<OwnRide & { endsAt: Date }>> {
  const { guestHours } = await rulesNow(GATE_RULES)
  return (await rides(sql`b.id = ${bookingId}::uuid`)).map(r => ({ ...r, endsAt: guestGateEnds(r.lastDate, guestHours) })).filter(r => r.endsAt > now)
}

/** What a driver's link opens; null before its day, once it has stopped, and for any other token */
export async function guestGateByToken(token: string, now = new Date()): Promise<{ gate: GateView, endsAt: string } | null> {
  const t = readGuestToken(token)
  if (!t) return null
  const { id } = t
  const [r] = await rides(sql`g.id = ${id}::uuid`)
  if (!r || !t.fits(r.onDate) || !guestGateOpens(r.onDate, now)) return null
  const rules = await rulesNow(GATE_RULES)
  const endsAt = guestGateEnds(r.lastDate, rules.guestHours)
  if (endsAt <= now) return null
  const [row] = await getAdminDB().select().from(gate).where(eq(gate.id, id)).limit(1)
  return row ? { gate: gateView(row, { name: null, open: false, rules }, now), endsAt: endsAt.toISOString() } : null
}

/** Gives a ride's gate to whoever runs it, on its day: the caller has checked it is theirs. Who asked is written down first, or it isn't given */
export async function giveGuestGate(lineId: string, userId: string, now = new Date()): Promise<{ path: string, endsAt: string }> {
  const [r] = await rides(sql`l.id = ${lineId}::uuid`)
  if (!r?.gateId) throw createError({ statusCode: 404, statusMessage: 'The guest hasn\'t pinned their gate.' })
  const { guestHours } = await rulesNow(GATE_RULES)
  const endsAt = guestGateEnds(r.lastDate, guestHours)
  if (endsAt <= now) throw createError({ statusCode: 410, statusMessage: 'This trip is over, so its link has stopped.' })
  if (!guestGateOpens(r.onDate, now)) throw createError({ statusCode: 403, statusMessage: 'The guest\'s gate opens on the day.' })
  if (!await trace({ action: 'gate.given', userId, subject: { type: 'booking_line', id: lineId }, facts: { gate: r.gateId } })) throw createError({ statusCode: 503, statusMessage: 'That couldn\'t be written down, so it isn\'t shown. Try again.' })
  return { path: `/gate/${guestGateToken(r.gateId, r.onDate)}`, endsAt: endsAt.toISOString() }
}
/** From two hours before its day begins, as the guest's number does for a pick-up just after midnight (D205) */
export const guestGateOpens = (onDate: string, now: Date) => now.getTime() >= Date.parse(`${onDate}T00:00:00Z`) - 2 * 3_600_000

type Tx = Parameters<Parameters<ReturnType<typeof getAdminDB>['transaction']>[0]>[0]
/** Deletes guests' gates and queues their photos' copies to go with them */
async function drop(tx: Tx, where: SQL): Promise<number> {
  const gone = (await tx.execute(sql`delete from gate g using booking_line l, booking b where l.id = g.booking_line_id and b.id = l.booking_id and g.kind = 'guest' and ${where} returning g.photo_id as photo`)).rows as Array<{ photo: string | null }>
  await dropGatePhotos(gone.flatMap(g => g.photo ?? []), tx)
  return gone.length
}
/** A guest who is forgotten takes their gates with them */
export const forgetGates = (tx: Tx, bookingIds: string[]) => bookingIds.length ? drop(tx, sql`b.id in (${sql.join(bookingIds.map(id => sql`${id}::uuid`), sql`, `)})`) : Promise.resolve(0)
/** For the guest's own copy of what we hold */
export async function gatesOfBookings(ids: string[]) {
  if (!ids.length) return []
  return await getAdminDB().select({ bookingId: bookingLine.bookingId, forStop: bookingLine.label, lat: gate.lat, lng: gate.lng, nextTo: gate.landmark, lookFor: gate.look, photo: sql<boolean>`${gate.photoId} is not null`, pinnedAt: gate.createdAt })
    .from(gate).innerJoin(bookingLine, eq(bookingLine.id, gate.bookingLineId)).where(inArray(bookingLine.bookingId, ids))
}
/** The one thing taken back by the guest themselves */
export const removeGuestGate = (lineId: string) => getAdminDB().transaction(async (tx) => {
  const n = await drop(tx, sql`l.id = ${lineId}::uuid`)
  if (n) await trace({ action: 'gate.removed', subject: { type: 'booking_line', id: lineId } }, tx)
  return n
})
/** Every night: the gates whose trips are over, or won't happen */
export async function clearOldGuestGates(): Promise<number> {
  const { guestHours } = await rulesNow(GATE_RULES)
  return await getAdminDB().transaction(async (tx) => {
    const n = await drop(tx, sql`((${LAST_DAY} + 1)::timestamp + make_interval(hours => ${guestHours}) < now() at time zone 'UTC' or b.status in ('cancelled', 'refunded', 'expired') or l.status in ('cancelled', 'declined'))`)
    if (n) await trace({ action: 'gate.guests_cleared', level: 'platform', facts: { items: n } }, tx)
    return n
  })
}
