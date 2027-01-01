import { and, eq, inArray, sql } from 'drizzle-orm'
import { approval, booking, bookingLine, payment, paymentRefund, tripIncident, tripIncidentEvent } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { previewCancel } from '../../../booking/server/utils/cancelBooking'
import { owedBackAlready } from '../../../booking/server/utils/changesOwedBack'
import { moveRefusal } from '../../../booking/server/utils/moveBooking'
import { leftForMany } from '../../../booking/server/utils/owed'
import { changeOffers } from '../../../booking/server/utils/weatherChanges'
import { departuresWithRoom } from '../../../booking/server/utils/weatherPlans'
import { BookingError } from '../../../booking/server/utils/submitBooking'
import { splitRefund, type CancelPayment } from '../../../booking/shared/utils/cancel'
import { paymentNet, tripMoney, tripTotal } from '../../../booking/shared/utils/payments'
import { MIN_REFUND_PESEWAS } from '../../../booking/shared/utils/refundRules'
import { formatCedis as cedisOrNone } from '../../../catalogue/shared/utils/money'
import { paidForStop } from '../../shared/utils/paidForStop'
import type { IncidentKind } from '../../shared/utils/runbooks'
import { accraDay, accraMinute, minutesOf, type DayStop } from './dayStops'

/**
 * What a guest can have when a trip goes wrong (#1113, D477). **Every amount
 * is the booking layer's own**: `previewCancel()` for what their terms give
 * back or everything they paid, `paidForStop()` for what they paid for one
 * stop, `changeOffers()` for another day or another stop in bad weather.
 * Nothing here moves money. What the terms allow is done on the booking's own
 * page, with two-step sign-in; anything more is asked for and waits for
 * somebody else's yes (D451).
 */
export interface Remedy {
  key: 'own_terms' | 'everything' | 'another_day' | 'later' | 'weather' | 'this_stop' | 'more'
  title: string
  says: string
  amountPesewas: number | null
  /** Beyond the terms: asked for here, up to this much, and approved by somebody else */
  askUpTo: number | null
  /** Where it is done: the booking's own page */
  onBooking: boolean
}
const formatCedis = (n: number) => cedisOrNone(n) ?? 'GH₵0'
/** A partner or the weather stopped the day: the guest chooses everything back or another day free (PRD, Changes and cancellations) */
const NOT_THEIRS: IncidentKind[] = ['partner_no_show', 'vehicle_breakdown', 'weather']

type Db = ReturnType<typeof getAdminDB>
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
export interface Part { reference: string, amountPesewas: number }
/** A press is being asked for this long at most; after it, one the server lost on the way counts for nothing and may be pressed again */
export const ASKING_MS = 120_000
type AskFacts = Record<string, string | number | null> | null
export const askParts = (f: AskFacts): Part[] => JSON.parse(String(f?.parts ?? '[]'))
export const askIds = (f: AskFacts): string[] => String(f?.approvals ?? '').split(' ').filter(Boolean)
export const beingAsked = (f: AskFacts, now: Date) => !!f?.asking && now.getTime() - Date.parse(String(f.asking)) < ASKING_MS

/** What was asked for on a booking's incidents and may still go, or went: each part, for the stop it was about */
async function asksOn(db: Db | Tx, bookingId: string, now: Date) {
  const rows = await db.select({ facts: tripIncidentEvent.facts, line: tripIncident.lineId }).from(tripIncidentEvent).innerJoin(tripIncident, eq(tripIncident.id, tripIncidentEvent.incidentId)).where(and(eq(tripIncident.bookingId, bookingId), eq(tripIncidentEvent.what, 'refund_asked')))
  const ids = rows.flatMap(r => askIds(r.facts))
  const inbox = ids.length ? await db.select({ id: approval.id, status: approval.status, expiresAt: approval.expiresAt }).from(approval).where(inArray(approval.id, ids)) : []
  const counts = (id: string) => inbox.some(a => a.id === id && (['doing', 'unsure', 'approved'].includes(a.status) || (a.status === 'waiting' && a.expiresAt > now)))
  return rows.flatMap(({ facts, line }) => {
    const asked = askIds(facts)
    return askParts(facts).flatMap((p, n) => n < asked.length ? counts(asked[n]!) ? [{ ...p, line, inbox: true }] : [] : beingAsked(facts, now) ? [{ ...p, line, inbox: false }] : [])
  })
}

/**
 * What can still go back for this trip, payment by payment: its own payments,
 * never an in-stay order's, less what is owed back already and what already
 * waits for a yes, whoever asked. With its payer, so an amount is shared the
 * way the booking layer shares any refund (D179). Nothing on a company's
 * account: money sent back there is owed again (D342).
 */
export async function roomToRefund(db: Db | Tx, b: typeof booking.$inferSelect, now = new Date()): Promise<{ payments: CancelPayment[], total: number }> {
  if (b.onCreditAt) return { payments: [], total: 0 }
  const [payments, refunds] = await Promise.all([db.select().from(payment).where(eq(payment.bookingId, b.id)), db.select().from(paymentRefund).where(eq(paymentRefund.bookingId, b.id))])
  const left = (p: typeof payments[number]) => paymentNet(p, refunds).refundable
  const trip = tripMoney(payments, refunds).payments.filter(p => p.status === 'success')
  const asCancel = (p: typeof payments[number], refundable: number): CancelPayment => ({ id: p.id, reference: p.reference, paidAt: p.paidAt, refundable, payerId: p.payerId ?? undefined })
  const owed = await owedBackAlready(db, b, { refundable: id => payments.filter(p => p.id === id && p.status === 'success').reduce((n, p) => n + left(p), 0), spread: n => splitRefund(n, trip.map(p => asCancel(p, left(p)))) })
  const refs = trip.map(p => p.reference)
  const waiting = refs.length ? (await db.execute(sql`select input->>'reference' as reference, sum((input->>'amountPesewas')::int)::int as n from approval where kind = 'refund' and (status in ('doing', 'unsure') or status = 'waiting' and expires_at > now()) and input->>'reference' in (${sql.join(refs.map(r => sql`${r}`), sql`, `)}) group by 1`)).rows as Array<{ reference: string, n: number }> : []
  const going = (await asksOn(db, b.id, now)).filter(p => !p.inbox)
  const out = trip.map((p) => {
    const spoken = owed.filter(x => x.paymentId === p.id).reduce((n, x) => n + x.amountPesewas, 0) + (waiting.find(w => w.reference === p.reference)?.n ?? 0) + going.filter(x => x.reference === p.reference).reduce((n, x) => n + x.amountPesewas, 0)
    return asCancel(p, Math.max(0, left(p) - spoken))
  })
  return { payments: out, total: out.reduce((n, p) => n + p.refundable, 0) }
}
/** Asked for already on one stop, waiting or gone: two people on duty would otherwise each ask for all of it */
export const askedForStop = async (db: Db | Tx, bookingId: string, lineId: string, now = new Date()) => (await asksOn(db, bookingId, now)).filter(p => p.line === lineId).reduce((n, p) => n + p.amountPesewas, 0)

type Preview = Awaited<ReturnType<typeof previewCancel>>
async function preview(code: string, why: 'guest' | 'full_refund', hostId: string): Promise<{ p: Preview | null, cant: string | null }> {
  try { return { p: await previewCancel(code, why, hostId), cant: null } }
  catch (e) {
    if (e instanceof BookingError) return { p: null, cant: e.message }
    throw e
  }
}

export async function remediesFor(s: DayStop, kind: IncidentKind, now = new Date()): Promise<Remedy[]> {
  const db = getAdminDB()
  const [row] = await db.select({ b: booking, l: bookingLine }).from(bookingLine).innerJoin(booking, eq(booking.id, bookingLine.bookingId)).where(and(eq(bookingLine.id, s.lineId), eq(booking.id, s.bookingId))).limit(1)
  if (!row) return []
  const { b, l } = row
  const out: Remedy[] = []
  const whole = await preview(b.code, 'full_refund', s.hostId)
  const canCancel = !!whole.p?.cancellable
  const back = whole.p?.refundPesewas ?? 0
  const { total: room } = await roomToRefund(db, b, now)
  const invoice = b.onCreditAt ? ' It is on a company\'s account, so what they owe changes too: the booking\'s page shows it.' : ''

  if (NOT_THEIRS.includes(kind)) {
    if (['confirmed', 'balance_due', 'paid'].includes(b.status) && s.onDate >= accraDay(now)) {
      const cant = await moveRefusal(b)
      out.push(cant
        ? { key: 'another_day', title: 'Another day isn\'t possible here', says: cant, amountPesewas: null, askUpTo: null, onBooking: false }
        : { key: 'another_day', title: 'Another day, at no extra cost', says: 'The whole trip moves. On the booking\'s page choose Change the date, and tick Keep today\'s price.', amountPesewas: 0, askUpTo: null, onBooking: true })
    }
    if (canCancel) out.push({ key: 'everything', title: `Everything back: ${formatCedis(back)}`, says: `The whole trip is cancelled and all they paid goes back. On the booking's page choose Cancel, then Give everything back.${invoice}`, amountPesewas: back, askUpTo: null, onBooking: true })
  }
  if (kind === 'weather' && s.onDate > accraDay(now) && l.productId) {
    const o = await changeOffers(b.id, { product: l.productSlug, day: l.day }, now).catch(() => null)
    const costs = (d: number) => d > 0 ? `${formatCedis(d)} more` : d < 0 ? `${formatCedis(-d)} back` : 'the same price'
    const words = [o?.nextDay ? `the next day, ${costs(o.nextDay.differencePesewas)}` : null, ...(o?.swaps ?? []).map(x => `${x.label} instead, ${costs(x.differencePesewas)}`)].filter(Boolean)
    if (words.length) out.push({ key: 'weather', title: 'Only this stop changes', says: `The guest chooses on their booking page: ${words.join('; ')}.`, amountPesewas: null, askUpTo: null, onBooking: false })
  }
  if (kind === 'late_guest') {
    if (l.productId && s.onDate === accraDay(now)) {
      const places = l.units ?? 1
      const later = (await departuresWithRoom(l.productId, s.onDate, places, l.id)).filter(d => d.room && (minutesOf(d.time) ?? 0) > accraMinute(now) && d.time !== s.startTime).map(d => d.time)
      out.push({ key: 'later', title: later.length ? `A later start: ${later.join(', ')}` : 'No later start with room today', says: later.length ? 'There is room now; nothing is held. Agree it with the partner on the phone.' : 'Ask the partner whether they will wait.', amountPesewas: null, askUpTo: null, onBooking: false })
    }
    const own = await preview(b.code, 'guest', s.hostId)
    if (own.cant) out.push({ key: 'own_terms', title: 'What their terms give back', says: own.cant, amountPesewas: null, askUpTo: null, onBooking: true })
    else if (own.p?.cancellable) out.push({ key: 'own_terms', title: `Their own terms, if they cancel today: ${formatCedis(own.p.refundPesewas)} back`, says: `${formatCedis(own.p.keptPesewas)} is kept. This cancels the whole trip, not one stop.${invoice}`, amountPesewas: own.p.refundPesewas, askUpTo: null, onBooking: true })
  }
  // Beyond the terms, whatever went wrong: somebody else says yes
  if (b.onCreditAt) out.push({ key: 'more', title: 'Money back comes off their invoice', says: 'It is on a company\'s account. Agree what comes off, and change it on the company\'s page.', amountPesewas: null, askUpTo: null, onBooking: false })
  else if (room > 0) {
    const [{ orders }] = (await db.execute(sql`select coalesce(sum(amount_pesewas) filter (where stay_order_id is not null and status = 'accepted'), 0)::int as orders from booking_line where booking_id = ${b.id}::uuid`)).rows as [{ orders: number }]
    const asked = await askedForStop(db, b.id, l.id, now)
    // One that came off already (swapped for the weather, or cancelled) was settled then
    const price = ['cancelled', 'declined'].includes(l.status) ? 0 : paidForStop({ amountPesewas: l.amountPesewas }, { totalPesewas: tripTotal(b), discountPesewas: b.discountPesewas, ordersPesewas: orders - b.inStayPesewas, onDate: b.onDate }, accraDay(now))
    const stop = Math.min(room, Math.max(0, price - asked))
    const left = (await leftForMany(db, [b])).get(b.id)?.leftPesewas ?? 0
    const before = asked > 0 ? ` ${formatCedis(asked)} was asked for already for this stop.` : ''
    if (stop > 0 && kind !== 'late_guest') out.push({ key: 'this_stop', title: `Only this stop back: ${formatCedis(stop)}`, says: `${left > 0 ? `Its price. ${formatCedis(left)} of the trip is still to pay.` : asked > 0 ? 'What is left of its price.' : 'What they paid for it.'} The rest of the trip goes on. Somebody else approves it first.${before}`, amountPesewas: stop, askUpTo: room, onBooking: false })
    else out.push({ key: 'more', title: 'Something to make up for it', says: `Up to ${formatCedis(room)}, all they have paid that isn't going back already. Somebody else approves it first.${before}`, amountPesewas: null, askUpTo: room, onBooking: false })
  }
  return out
}

/** Which payments an amount would come back from, as the booking layer shares any refund: over the payers, then the newest first. Called under the booking's lock. `rest`: what isn't asked for yet of an ask that was refused part way */
export async function refundParts(tx: Db | Tx, b: typeof booking.$inferSelect, amountPesewas: number, now = new Date(), rest?: Part[]): Promise<Part[]> {
  if (b.onCreditAt) throw createError({ statusCode: 409, statusMessage: 'It is on a company\'s account: take it off their invoice instead.' })
  const { payments, total } = await roomToRefund(tx, b, now)
  if (amountPesewas > total) throw createError({ statusCode: 422, statusMessage: total > 0 ? `At most ${formatCedis(total)}: all they have paid that isn't going back already.` : 'There is nothing left to give back: it has gone, or waits in System → Approvals.' })
  // Going on with what a refusal left: the same payers' parts, never shared out again
  if (rest) {
    if (rest.some(r => (payments.find(p => p.reference === r.reference)?.refundable ?? 0) < r.amountPesewas)) throw createError({ statusCode: 409, statusMessage: 'What is left has changed since. Look at what was done, then ask again.' })
    return rest
  }
  const parts = splitRefund(amountPesewas, payments).filter(x => x.amountPesewas > 0).map(({ reference, amountPesewas: part }) => ({ reference, amountPesewas: part }))
  if (parts.some(p => p.amountPesewas < MIN_REFUND_PESEWAS)) throw createError({ statusCode: 422, statusMessage: `They paid in ${payments.length} payments, and one would get back less than GH₵1, which can't be sent. Ask for a little more or less.` })
  return parts
}
