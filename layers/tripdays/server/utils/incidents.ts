import { and, asc, desc, eq, gte, inArray, isNull, sql } from 'drizzle-orm'
import { approval, booking, organization, product, tripIncident, tripIncidentEvent, user as userTable } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { MessageRetry, notifyGuest, type DispatchResult } from '~~/server/utils/notify'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { gsmText } from '~~/server/utils/sms'
import { trace } from '../../../activity/server/utils/trace'
import { bookingToken } from '../../../booking/server/utils/bookingLink'
import { linkKeep } from '../../../booking/server/utils/retentionPeriods'
import { distanceMetres, firstName } from '../../../booking/shared/utils/liveDay'
import { receiptSettings } from '../../../booking/shared/utils/receipt'
import { addDays } from '../../../catalogue/shared/utils/stayDates'
import { logLedger } from '../../../messaging/server/utils/notices'
import { askAsPerson } from '../../../rules/server/approvals/approvals'
import { askForALook } from '../../../rules/server/playbooks/run'
import { openCorrectiveAction } from '../../../rules/server/utils/correctiveActionOpen'
import { ruleLimits } from '../../../rules/server/utils/rulebook'
import { fillMessage, hospitalsNear, TROUBLE_WORDS, MESSAGE_MAX, oneLine, type IncidentFault, type IncidentKind, type RunbookStep } from '../../shared/utils/runbooks'
import { minutesBetween, type IncidentLine, type IncidentView } from '../../shared/utils/incidentView'
import { TRIP_DAY_RULES } from '../../shared/utils/tripDayRules'
import { newsMessage } from '../../shared/utils/tripDayWords'
import { accraDay, dayStop, withItsTime } from './dayStops'
import { callAboutIncident, incidentRow, stopCallingAboutIncident, type Incident } from './incidentCalls'
import { refundParts, remediesFor } from './remedies'
import { runbookNow } from './runbookStore'

/**
 * When a trip goes wrong (#1113, D476): one incident for a stop and a kind of
 * trouble, from when somebody first said so to when it is closed. Its steps
 * are the runbook's as it was that minute. Each thing done is a row, written
 * once, and an event in the one log without its words. What people type is
 * cleared when the guest is forgotten.
 */
const problem = (statusCode: number, statusMessage: string) => createError({ statusCode, statusMessage })
type What = typeof tripIncidentEvent.$inferSelect['what']
type Tx = Parameters<Parameters<ReturnType<typeof getAdminDB>['transaction']>[0]>[0]
const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS
/** Somebody may write it down this many hours after they were told */
const TOLD_BACK_HOURS = 24
/** How far back the list goes, and what is said about a partner's others */
export const INCIDENT_LIST_DAYS = 90

async function kept(tx: Tx, i: Incident, what: What, by: string | null, o: { id?: string, step?: string, words?: string, facts?: Record<string, string | number | null>, trace?: Record<string, unknown> } = {}): Promise<boolean> {
  const [row] = await tx.insert(tripIncidentEvent).values({ ...(o.id ? { id: o.id } : {}), organizationId: i.organizationId, incidentId: i.id, what, step: o.step ?? null, words: o.words ?? null, facts: o.facts ?? null, byUser: by }).onConflictDoNothing().returning({ id: tripIncidentEvent.id })
  if (row) await trace({ action: `incident.${what}`, userId: by, subject: { type: 'booking', id: i.bookingCode }, facts: { incident: i.id, kind: i.kind, line: i.lineId, step: o.step, partner: i.partnerId, ...o.trace } }, tx)
  return !!row
}

/** The incident under its lock, open: two people at once take turns */
async function opened(tx: Tx, id: string): Promise<Incident> {
  const [i] = await tx.select().from(tripIncident).where(eq(tripIncident.id, id)).for('update')
  if (!i) throw problem(404, 'Not found')
  if (i.closedAt) throw problem(409, 'It is closed. Open it again to add to it.')
  return i
}

/** Whose record of failures it goes on (#1126): the partner's, when it may be theirs; else the thing on sale; a guest who is late is nobody's */
const subjectsOf = (i: Incident): string[] => {
  if (i.kind === 'late_guest') return []
  if (i.partnerId && ['partner_no_show', 'vehicle_breakdown', 'complaint'].includes(i.kind)) return [`partner:${i.partnerId}`]
  return i.productId ? [`product:${i.productId}`] : []
}
/** Counted once by its key, so asking again is harmless. It never stops anyone looking after the guest */
async function openItsAction(i: Incident) {
  await openCorrectiveAction({ key: `incident:${i.id}`, kind: 'incident', title: `${TROUBLE_WORDS[i.kind as IncidentKind].label}: ${i.stop}`, subjects: subjectsOf(i), bookingCode: i.bookingCode, on: i.toldAt.toISOString().slice(0, 10) })
    .catch((e: Error) => console.error(`[tripdays] incident ${i.id}: its corrective action didn't open, tonight's job tries again: ${e.name}`))
}

export interface OpenInput { line: string, kind: IncidentKind, /** When somebody first said so, when it wasn't just now */ toldAt?: string, /** Whoever opens it has it; else whoever is on duty is called */ mine: boolean }
export async function openIncident(o: OpenInput, by: string, now = new Date()): Promise<{ id: string, already: boolean }> {
  const found = await dayStop(o.line)
  const day = accraDay(now)
  if (!found || found.onDate < addDays(day, -1) || found.onDate > addDays(day, 1) || !['awaiting_partner', 'confirmed', 'balance_due', 'paid', 'completed'].includes(found.bookingStatus)) throw problem(404, 'That stop isn\'t yesterday\'s, today\'s or tomorrow\'s.')
  const s = await withItsTime(found)
  const told = o.toldAt ? new Date(o.toldAt) : now
  if (Number.isNaN(told.getTime()) || told.getTime() > now.getTime() + MINUTE_MS || told.getTime() < now.getTime() - TOLD_BACK_HOURS * HOUR_MS) throw problem(422, `Give a time in the last ${TOLD_BACK_HOURS} hours.`)
  const toldAt = new Date(Math.min(told.getTime(), now.getTime()))
  const { version, content } = await runbookNow(o.kind)
  const db = getAdminDB()
  const [b] = await db.select({ name: booking.contactName, forgotten: booking.forgottenAt }).from(booking).where(eq(booking.id, s.bookingId)).limit(1)
  const message = content.message ? fillMessage(content.message, { name: b?.forgotten ? 'there' : firstName(b?.name ?? ''), stop: s.label, time: s.startTime }).slice(0, MESSAGE_MAX) : ''
  const made = await db.transaction(async (tx) => {
    const [i] = await tx.insert(tripIncident).values({
      organizationId: s.hostId, bookingId: s.bookingId, bookingCode: s.code, lineId: s.lineId, partnerId: s.own ? null : s.runById, productId: s.productId,
      stop: s.label.slice(0, 200), onDate: s.onDate, startTime: s.startTime, kind: o.kind, toldAt, openedBy: by, ...(o.mine ? { answeredAt: now, answeredBy: by } : {}),
      runbookVersion: version, steps: content.steps, message
    }).onConflictDoNothing().returning()
    if (!i) return null
    await kept(tx, i, 'opened', by, { trace: { version } })
    if (o.mine) await kept(tx, i, 'answered', by, { trace: { minutes: minutesBetween(toldAt, now) } })
    return i
  })
  if (!made) {
    const [was] = await db.select({ id: tripIncident.id }).from(tripIncident).where(and(eq(tripIncident.lineId, s.lineId), eq(tripIncident.kind, o.kind), isNull(tripIncident.closedAt))).limit(1)
    if (!was) throw problem(409, 'Somebody closed it this moment. Try again.')
    if (o.mine) await answerIncident(was.id, by)
    return { id: was.id, already: true }
  }
  if (!o.mine) {
    await callAboutIncident(made.id)
    // R28's own look, at the minute its time is up: it calls again when that first round came to nothing
    const { minutes } = await ruleLimits('R28')
    await askForALook(new Date(Math.max(now.getTime(), toldAt.getTime() + Number(minutes) * MINUTE_MS) + 1000))
  }
  await openItsAction(made)
  return { id: made.id, already: false }
}

/** I've got it: the first response, once. The calls stop */
export async function answerIncident(id: string, by: string, now = new Date()): Promise<{ mine: boolean, by: string }> {
  const db = getAdminDB()
  const mine = await db.transaction(async (tx) => {
    const [i] = await tx.select().from(tripIncident).where(eq(tripIncident.id, id)).for('update')
    if (!i) throw problem(404, 'Not found')
    if (i.answeredAt || i.closedAt) return i.answeredBy === by
    await tx.update(tripIncident).set({ answeredAt: now, answeredBy: by }).where(eq(tripIncident.id, id))
    await kept(tx, i, 'answered', by, { trace: { minutes: minutesBetween(i.toldAt, now) } })
    return true
  })
  await stopCallingAboutIncident(id)
  if (mine) return { mine, by: 'You' }
  const [who] = await db.select({ name: userTable.name }).from(tripIncident).leftJoin(userTable, eq(userTable.id, tripIncident.answeredBy)).where(eq(tripIncident.id, id)).limit(1)
  return { mine: false, by: who?.name || 'Someone' }
}

/** A step ticked, or unticked. Doing one is answering it */
export async function tickStep(id: string, step: string, done: boolean, by: string) {
  await answerIncident(id, by)
  await getAdminDB().transaction(async (tx) => {
    const i = await opened(tx, id)
    if (!i.steps.some(s => s.id === step)) throw problem(404, 'It has no such step')
    const [last] = await tx.select({ what: tripIncidentEvent.what }).from(tripIncidentEvent).where(and(eq(tripIncidentEvent.incidentId, id), eq(tripIncidentEvent.step, step))).orderBy(desc(tripIncidentEvent.at), desc(tripIncidentEvent.id)).limit(1)
    // Ticked by two people at once: once
    if ((last?.what === 'step_done') === done) return
    await kept(tx, i, done ? 'step_done' : 'step_undone', by, { step })
  })
}
const someWords = (v: string, most: number, what: string) => {
  const words = v.trim()
  if (words.length < 3 || words.length > most) throw problem(422, `${what} (3 to ${most} characters).`)
  return words
}
export async function addNote(id: string, words: string, by: string) {
  const said = someWords(words, 1000, 'Write what happened')
  await getAdminDB().transaction(async tx => kept(tx, await opened(tx, id), 'note', by, { words: said }))
}

const OUTCOMES = ['whatsapp', 'sms', 'email'] as const
/**
 * Writes to the guest: that booking's own contact and nobody else, in words
 * whoever is on duty has read. `key` is the press: the same one again sends
 * nothing twice.
 */
export async function messageGuest(id: string, words: string, key: string, by: string): Promise<{ went: boolean, says: string }> {
  const said = oneLine(someWords(words, MESSAGE_MAX, 'Write the message'))
  const db = getAdminDB()
  const i = await db.transaction(async (tx) => {
    const row = await opened(tx, id)
    await kept(tx, row, 'message', by, { id: key, words: said })
    return row
  })
  const [e] = await db.select().from(tripIncidentEvent).where(eq(tripIncidentEvent.id, key)).limit(1)
  if (!e || e.incidentId !== id || e.what !== 'message') throw problem(409, 'Open it again, then send.')
  const [b] = await db.select().from(booking).where(eq(booking.id, i.bookingId)).limit(1)
  if (!b || b.forgottenAt) throw problem(410, 'This guest asked to be forgotten, so there is nobody to write to.')
  const r = receiptSettings()
  const m = newsMessage({ code: b.code, link: `${r.base}/booking/${b.code}?token=${encodeURIComponent(bookingToken(b.id, b.onDate, await linkKeep()))}`, words: e.words ?? said, brand: r.brand })
  const target = { bookingId: b.id, code: b.code, audience: 'guest' as const, kind: 'trip_news' as const, subject: key }
  const smsMissing = r.missing.filter(x => x !== 'NUXT_APP_NOTIFY_EMAIL')
  let outcomes: DispatchResult['outcomes']
  try {
    ({ outcomes } = await notifyGuest({
      kind: target.kind, subject: key,
      booking: { id: b.id, code: b.code, contactEmail: b.contactEmail, contactPhone: b.contactPhone }, payer: { isOrganiser: true, email: null, phone: null }, ledger: logLedger(target),
      content: {
        whatsapp: () => m.template,
        sms: () => smsMissing.length ? { missing: smsMissing } : { text: gsmText(m.sms), label: `trip_news for ${b.code}` },
        email: () => r.missing.length ? { missing: r.missing } : { subject: m.subject, text: m.text, from: `${r.brand.name} <${r.from}>`, idempotencyKey: `news-${key}` }
      }
    }))
  }
  catch (err) {
    if (!(err instanceof MessageRetry)) throw err
    outcomes = err.outcomes
  }
  const how = Object.fromEntries(OUTCOMES.map(c => [c, String((outcomes as Record<string, unknown>)[c] ?? '').split(':')[0] || null]))
  await db.update(tripIncidentEvent).set({ facts: how }).where(eq(tripIncidentEvent.id, key))
  const went = Object.values(how).some(x => ['sent', 'unclear', 'held'].includes(String(x)))
  return { went, says: went ? 'Sent. It isn\'t sure they have read it: ring as well if it matters.' : 'No message went. Ring them.' }
}

/** Asks for money back beyond the terms. It moves nothing: somebody else approves it in System → Approvals (D451) */
export async function askRefund(id: string, amountPesewas: number, why: string, key: string, by: string): Promise<{ asked: number }> {
  const reason = someWords(why, 300, 'Say why')
  const row = await incidentRow(id)
  if (!row) throw problem(404, 'Not found')
  const parts = await refundParts(row.bookingCode, row.organizationId, amountPesewas)
  const first = await getAdminDB().transaction(async tx => kept(tx, await opened(tx, id), 'refund_asked', by, { id: key, words: reason, facts: { amountPesewas }, trace: { amountPesewas } }))
  if (!first) return { asked: 0 }
  const asked: string[] = []
  try {
    for (const p of parts) asked.push((await askAsPerson('refund', p, `${TROUBLE_WORDS[row.kind as IncidentKind].label}, ${row.stop}: ${reason}`.slice(0, 300), by)).id)
  }
  finally {
    // What was asked for is on record even when a later part was refused
    await getAdminDB().update(tripIncidentEvent).set({ facts: { amountPesewas, approvals: asked.join(' ') || null } }).where(eq(tripIncidentEvent.id, key))
  }
  return { asked: asked.length }
}

export async function closeIncident(id: string, o: { fault: IncidentFault, outcome: string }, by: string) {
  const outcome = someWords(o.outcome, 500, 'Say what it came to')
  await answerIncident(id, by)
  const i = await getAdminDB().transaction(async (tx) => {
    const row = await opened(tx, id)
    if (o.fault === 'partner' && !row.partnerId) throw problem(422, 'The host runs this stop itself: choose Us.')
    await tx.update(tripIncident).set({ closedAt: new Date(), closedBy: by, fault: o.fault, outcome }).where(eq(tripIncident.id, id))
    await kept(tx, row, 'closed', by, { words: outcome, trace: { why: o.fault } })
    return row
  })
  await openItsAction(i)
}
export async function reopenIncident(id: string, by: string) {
  await getAdminDB().transaction(async (tx) => {
    const [i] = await tx.select().from(tripIncident).where(eq(tripIncident.id, id)).for('update')
    if (!i) throw problem(404, 'Not found')
    if (!i.closedAt) return
    const [other] = await tx.select({ id: tripIncident.id }).from(tripIncident).where(and(eq(tripIncident.lineId, i.lineId), eq(tripIncident.kind, i.kind), isNull(tripIncident.closedAt))).limit(1)
    if (other) throw problem(409, 'There is another one like it open for this stop.')
    await tx.update(tripIncident).set({ closedAt: null, closedBy: null, fault: null, outcome: null }).where(eq(tripIncident.id, id))
    await kept(tx, i, 'reopened', by)
  })
}

const lineFor = (i: Incident, answeredBy: string | null, partner: string | null): IncidentLine => ({
  id: i.id, kind: i.kind as IncidentKind, stop: i.stop, code: i.bookingCode, onDate: i.onDate, time: i.startTime, partner,
  toldAt: i.toldAt.toISOString(), answeredAt: i.answeredAt?.toISOString() ?? null, answeredBy: i.answeredAt ? answeredBy ?? 'Someone' : null, closedAt: i.closedAt?.toISOString() ?? null, fault: i.fault as IncidentFault | null
})
/** Open ones first, the newest first in each: every one open, and those of the last `days` */
export async function incidentLines(days: number): Promise<IncidentLine[]> {
  const rows = await getAdminDB().select({ i: tripIncident, by: userTable.name, partner: organization.name }).from(tripIncident)
    .leftJoin(userTable, eq(userTable.id, tripIncident.answeredBy)).leftJoin(organization, eq(organization.id, tripIncident.partnerId))
    .where(sql`${tripIncident.closedAt} is null or ${tripIncident.toldAt} > now() - make_interval(days => ${days})`).orderBy(sql`${tripIncident.closedAt} is not null`, desc(tripIncident.toldAt)).limit(200)
  return rows.map(r => lineFor(r.i, r.by, r.partner))
}

/**
 * The log for the work that learns from it (#1126, R5, R19): what went wrong,
 * whose doing it was, how long the first response took and what was given
 * back. Never a word somebody typed, never a guest.
 */
export interface IncidentRecord { id: string, kind: IncidentKind, bookingCode: string, partnerId: string | null, productId: string | null, onDate: string, toldAt: Date, minutesToAnswer: number | null, closedAt: Date | null, fault: IncidentFault | null, askedBackPesewas: number }
export async function incidentLog(o: { since: Date, partnerId?: string }): Promise<IncidentRecord[]> {
  const db = getAdminDB()
  const rows = await db.select().from(tripIncident).where(and(gte(tripIncident.toldAt, o.since), o.partnerId ? eq(tripIncident.partnerId, o.partnerId) : undefined)).orderBy(asc(tripIncident.toldAt))
  const asks = rows.length ? await db.select().from(tripIncidentEvent).where(and(inArray(tripIncidentEvent.incidentId, rows.map(r => r.id)), eq(tripIncidentEvent.what, 'refund_asked'))) : []
  return rows.map(i => ({
    id: i.id, kind: i.kind as IncidentKind, bookingCode: i.bookingCode, partnerId: i.partnerId, productId: i.productId, onDate: i.onDate, toldAt: i.toldAt,
    minutesToAnswer: i.answeredAt ? minutesBetween(i.toldAt, i.answeredAt) : null, closedAt: i.closedAt, fault: i.fault as IncidentFault | null,
    askedBackPesewas: asks.filter(a => a.incidentId === i.id && a.facts?.approvals).reduce((n, a) => n + Number(a.facts?.amountPesewas ?? 0), 0)
  }))
}

/** Where a stop is, to find a hospital near it */
export async function placesOf(productIds: string[]): Promise<Map<string, { lat: number, lng: number }>> {
  if (!productIds.length) return new Map()
  const rows = await getAdminDB().select({ id: product.id, lat: product.lat, lng: product.lng }).from(product).where(inArray(product.id, productIds))
  return new Map(rows.filter(r => r.lat != null && r.lng != null).map(r => [r.id, { lat: Number(r.lat), lng: Number(r.lng) }]))
}

export async function incidentView(id: string, me: { id: string, staff: boolean }, now = new Date()): Promise<IncidentView> {
  const db = getAdminDB()
  const i = await incidentRow(id)
  if (!i) throw problem(404, 'Not found')
  const [events, s, emergency, places, [b], { numberDays, hospitalKm }] = await Promise.all([
    db.select({ e: tripIncidentEvent, by: userTable.name }).from(tripIncidentEvent).leftJoin(userTable, eq(userTable.id, tripIncidentEvent.byUser)).where(eq(tripIncidentEvent.incidentId, id)).orderBy(asc(tripIncidentEvent.at), asc(tripIncidentEvent.id)),
    dayStop(i.lineId), runbookNow('emergency'), placesOf(i.productId ? [i.productId] : []),
    db.select({ name: booking.contactName, forgotten: booking.forgottenAt, status: booking.status }).from(booking).where(eq(booking.id, i.bookingId)).limit(1), rulesNow(TRIP_DAY_RULES)
  ])
  const [[partner], [host], [answered]] = await Promise.all([
    i.partnerId ? db.select({ name: organization.name }).from(organization).where(eq(organization.id, i.partnerId)).limit(1) : [],
    db.select({ slug: organization.slug, name: organization.name }).from(organization).where(eq(organization.id, i.organizationId)).limit(1),
    i.answeredBy ? db.select({ name: userTable.name }).from(userTable).where(eq(userTable.id, i.answeredBy)).limit(1) : []
  ])
  const asked = events.flatMap(({ e }) => String(e.facts?.approvals ?? '').split(' ').filter(Boolean))
  const [approvals, theirs, remedies, limits] = await Promise.all([
    asked.length ? db.select({ id: approval.id, status: approval.status }).from(approval).where(inArray(approval.id, asked)) : [],
    i.partnerId ? incidentLog({ since: new Date(now.getTime() - INCIDENT_LIST_DAYS * 24 * HOUR_MS), partnerId: i.partnerId }) : [],
    s && !i.closedAt ? remediesFor(s, i.kind as IncidentKind, now) : [], ruleLimits('R28')
  ])
  const doneBy = (step: string) => {
    const last = events.filter(({ e }) => e.step === step).at(-1)
    return last?.e.what === 'step_done' ? { by: last.by ?? 'Someone', at: last.e.at.toISOString() } : null
  }
  return {
    ...lineFor(i, answered?.name ?? null, partner?.name ?? host?.name ?? null),
    lineId: i.lineId, hostSlug: host?.slug ?? '', host: host?.name ?? '', staff: me.staff, bookingStatus: b?.status ?? '', lead: b && !b.forgotten ? firstName(b.name) : null,
    partnerPhone: s?.phone ?? null, own: !i.partnerId, surprise: !!s?.surprise, withinMinutes: Number(limits.minutes),
    steps: (i.steps as RunbookStep[]).map(x => ({ ...x, done: doneBy(x.id) })), message: b?.forgotten ? '' : i.message, outcome: i.outcome,
    log: events.map(({ e, by }) => ({ id: e.id, what: e.what, step: e.step ? (i.steps.find(x => x.id === e.step)?.text ?? null) : null, words: e.words, by: e.byUser === me.id ? 'You' : by ?? 'Someone', at: e.at.toISOString(), amountPesewas: e.what === 'refund_asked' ? Number(e.facts?.amountPesewas ?? 0) : null, approvals: String(e.facts?.approvals ?? '').split(' ').filter(Boolean).map(a => approvals.find(x => x.id === a)?.status ?? 'waiting'), went: e.what === 'message' && e.facts ? OUTCOMES.filter(c => ['sent', 'unclear', 'held'].includes(String(e.facts![c]))) : null })),
    remedies, partnerBefore: theirs.filter(x => x.id !== i.id).length, logDays: INCIDENT_LIST_DAYS,
    emergency: { numbers: emergency.content.numbers, near: hospitalsNear(i.productId ? places.get(i.productId) ?? null : null, emergency.content.hospitals, distanceMetres) }, today: accraDay(now), numberDays, hospitalKm
  }
}

/** Once a night: what people typed about a guest who has since been forgotten, and an action that didn't open that day */
export async function tidyIncidents(): Promise<number> {
  const db = getAdminDB()
  const words = (await db.execute(sql`update trip_incident_event e set words = null from trip_incident i join booking b on b.id = i.booking_id where e.incident_id = i.id and e.words is not null and b.forgotten_at is not null returning e.id`)).rows.length
    + (await db.execute(sql`update trip_incident i set outcome = null, message = '' from booking b where b.id = i.booking_id and (i.outcome is not null or i.message <> '') and b.forgotten_at is not null returning i.id`)).rows.length
  if (words) await trace({ action: 'incident.words_cleared', level: 'platform', facts: { items: words } })
  for (const i of await db.select().from(tripIncident).where(sql`${tripIncident.createdAt} > now() - interval '3 days'`)) await openItsAction(i)
  return words
}
