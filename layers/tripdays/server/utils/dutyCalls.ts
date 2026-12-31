import { and, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm'
import { dutyCall, dutyPerson, user as userTable } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { messageWent } from '../../../booking/shared/utils/tryAgain'
import { sendToPhone, type LogTarget } from '~~/server/utils/messageLog'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { trace } from '../../../activity/server/utils/trace'
import { oneEmail } from '../../../booking/server/utils/sendOnce'
import { reportUnanswered, scoutStillOut } from '../../../field/server/utils/fieldReportCalls'
import { answerReport } from '../../../field/server/utils/fieldReports'
import { platformOrg } from '../../../field/server/utils/scoutAccess'
import { receiptSettings } from '../../../booking/shared/utils/receipt'
import { logLedger } from '../../../messaging/server/utils/notices'
import { tellTeam } from '../../../rules/server/playbooks/tell'
import { dutyNext } from '../../shared/utils/dutyOrder'
import { addDays } from '../../../catalogue/shared/utils/stayDates'
import { TRIP_DAY_RULES } from '../../shared/utils/tripDayRules'
import { dutyMessage } from '../../shared/utils/tripDayWords'
import { accraDay, dayStop, isPickup, waitsForAnswer } from './dayStops'
import { incidentUnanswered } from './incidentCalls'
import { answerIncident } from './incidents'
import { driverOf } from './driverRead'
import { withTheGuest } from './tripDrivers'
import { next } from './followUps'
import { mayBeOn, onDuty } from './dutyRoster'

/**
 * Calling whoever is on duty (#1112, D475): by WhatsApp or text, with an email
 * beside it, one person at a time until somebody has it. Who is called comes
 * from the roster alone, never from a request. A call says the stop and the
 * booking's code, never a guest.
 */
export type DutyCall = typeof dutyCall.$inferSelect
export type CallKind = DutyCall['kind']
export interface CallAbout { kind: CallKind, subject: string, bookingId: string | null, title: string, what: string, /** The playbook's run that asked: one call for a run, however often it is taken up again */ runId?: string }

/** Whether what a call is about still needs somebody. A stop answered, or a driver sent, ends the call by itself */
const isNeeded: Record<CallKind, (id: string) => Promise<boolean>> = {
  async stop_unconfirmed(id) {
    const s = await dayStop(id)
    return !!s && waitsForAnswer(s)
  },
  async driver_missing(id) {
    const s = await dayStop(id)
    // Moved to a later day meanwhile: that day has a look of its own
    return !!s && isPickup(s) && s.onDate >= accraDay() && s.onDate <= addDays(accraDay(), 1) && !withTheGuest(await driverOf(id), s.onDate)
  },
  // Until somebody takes it (#1113)
  incident: incidentUnanswered,
  // A scout's report, until somebody has it; a scout, until they are back (#1108)
  field_report: reportUnanswered,
  check_out: scoutStillOut
}
export const stillNeeded = (c: Pick<DutyCall, 'kind' | 'subject'>) => isNeeded[c.kind](c.subject.split(':')[1]!)

/** Starts calling, once for what it is about however often it is asked for. The call and its first job are kept together or not at all */
export async function startCall(a: CallAbout): Promise<{ id: string, started: boolean }> {
  const { callMinutes, callRounds } = await rulesNow(TRIP_DAY_RULES)
  const people = await onDuty(accraDay())
  const { id: org } = await platformOrg()
  return getAdminDB().transaction(async (tx) => {
    const [c] = await tx.insert(dutyCall).values({ organizationId: org, ...a, people: people.map(p => p.id), waitMinutes: callMinutes, rounds: callRounds }).onConflictDoNothing().returning()
    if (!c) {
      const [open] = await tx.select({ id: dutyCall.id }).from(dutyCall).where(and(eq(dutyCall.kind, a.kind), eq(dutyCall.subject, a.subject), or(eq(dutyCall.status, 'calling'), a.runId ? eq(dutyCall.runId, a.runId) : sql`false`))).limit(1)
      return { id: open?.id ?? '', started: false }
    }
    await next({ do: 'call', call: c.id, step: 0 }, 0, tx)
    return { id: c.id, started: true }
  })
}

const factsOf = (c: DutyCall) => ({ kind: c.kind, item: c.subject.split(':')[1] })

/**
 * Call number `step`. The step is taken under the row's lock, with the job for
 * the one after it, so a job that runs twice sends the same message and never
 * calls two people; the message itself goes once by its ledger.
 */
export async function callNext(callId: string, step: number, now = new Date()): Promise<string> {
  const db = getAdminDB()
  const [open] = await db.select().from(dutyCall).where(eq(dutyCall.id, callId)).limit(1)
  if (!open || (open.status !== 'calling' && open.status !== 'nobody')) return 'somebody has it'
  if (open.status === 'calling' && !await stillNeeded(open)) {
    await endCalls(open.subject, open.kind)
    return 'sorted by itself'
  }
  const taken = open.status === 'nobody' ? { c: open, person: null } : await db.transaction(async (tx) => {
    await tx.execute(sql`select id from duty_call where id = ${callId}::uuid for update`)
    const [c] = await tx.select().from(dutyCall).where(eq(dutyCall.id, callId)).limit(1)
    if (c?.status !== 'calling' || c.step > step + 1) return null
    const person = dutyNext(c.people, c.rounds, step)
    if (c.step === step + 1) return { c, person }
    if (!person) {
      const [r] = await tx.update(dutyCall).set({ status: 'nobody', nextAt: null }).where(eq(dutyCall.id, callId)).returning()
      await trace({ action: 'tripdays.call_unanswered', level: 'platform', outcome: 'failure', subject: { type: 'duty_call', id: callId }, facts: { ...factsOf(c), calls: c.step } }, tx)
      return { c: r!, person: null }
    }
    const [r] = await tx.update(dutyCall).set({ step: step + 1, nextAt: new Date(now.getTime() + c.waitMinutes * 60_000) }).where(eq(dutyCall.id, callId)).returning()
    await next({ do: 'call', call: callId, step: step + 1 }, c.waitMinutes * 60, tx)
    return { c: r!, person }
  })
  if (!taken) return 'called already'
  if (!taken.person) return nobodyHasIt(taken.c)
  const reached = await sendCall(taken.c, taken.person, step)
  // Nothing could be sent to them at all: the next person is called now, not in ten minutes. The later job finds this step done
  if (!reached) await next({ do: 'call', call: callId, step: step + 1 })
  return `call ${step + 1}${reached ? '' : ', not reached'}`
}

async function sendCall(c: DutyCall, personId: string, step: number): Promise<boolean> {
  const db = getAdminDB()
  const [p] = await db.select({ phone: dutyPerson.phone, endedAt: dutyPerson.endedAt, email: userTable.email }).from(dutyPerson).leftJoin(userTable, eq(userTable.id, dutyPerson.userId)).where(eq(dutyPerson.id, personId)).limit(1)
  if (!p?.phone || p.endedAt) return false
  const s = receiptSettings()
  const m = dutyMessage({ id: c.id, title: c.title, what: c.what, minutes: c.waitMinutes, base: s.base, brand: s.brand })
  const target: LogTarget = { bookingId: null, code: '', audience: null, kind: 'duty_page', subject: `${c.id}:${step}` }
  const phone = await sendToPhone(target, p.phone, m.template, m.sms)
  let went = ['sent', 'unclear', 'held', 'sending'].includes(phone.outcome)
  if (p.email) {
    const ledger = logLedger(target)
    if ((await ledger.claim('email')).claimed) {
      const got = await oneEmail(s, [p.email], m, `duty-${c.id}-${step}`)().catch(() => 'failed')
      const status = got === 'repeat' ? 'sent' : got.startsWith('failed') ? 'failed' : got as 'sent' | 'held' | 'no_address' | 'not_configured'
      await ledger.mark('email', status, { sentAt: status === 'sent' ? new Date() : null })
      went ||= messageWent([{ channel: 'email', status, retry: false, cover: null, createdAt: new Date(), updatedAt: new Date() }])
    }
  }
  await trace({ action: 'tripdays.called', level: 'platform', outcome: went ? 'success' : 'failure', subject: { type: 'duty_call', id: c.id }, facts: { ...factsOf(c), calls: step + 1, channel: phone.channel } })
  return went
}

/** Everyone was called, or nobody is on duty: the attention addresses and phones hear of it. A refused email is tried again by the job */
async function nobodyHasIt(c: DutyCall): Promise<string> {
  if (c.toldAt) return 'told already'
  const why = c.people.length ? 'Nobody on duty has taken it.' : 'Nobody is on the duty roster today.'
  const told = await tellTeam({ name: 'duty', ids: [c.id], title: c.title, what: `${c.what} ${why}`, path: `82brands/trip-days?call=${c.id}`, text: `${c.title}.\n${c.what}\n${why}` })
  if (!told) throw new Error('the team couldn\'t be told yet')
  await getAdminDB().update(dutyCall).set({ toldAt: new Date() }).where(eq(dutyCall.id, c.id))
  return 'nobody has it: the team was told'
}

const whoTook = async (userId: string | null) => userId ? (await getAdminDB().select({ name: userTable.name }).from(userTable).where(eq(userTable.id, userId)).limit(1))[0]?.name || 'Someone' : 'Someone'

/** I've got it. The first to say so has it */
export async function takeCall(callId: string, userId: string, through: 'page' | 'whatsapp'): Promise<{ mine: boolean, by: string, title: string }> {
  const db = getAdminDB()
  const [c] = await db.update(dutyCall).set({ status: 'taken', takenBy: userId, takenAt: new Date(), nextAt: null }).where(and(eq(dutyCall.id, callId), inArray(dutyCall.status, ['calling', 'nobody']))).returning()
  if (c) {
    await trace({ action: 'tripdays.call_taken', level: 'platform', userId, subject: { type: 'duty_call', id: callId }, facts: { ...factsOf(c), through, calls: c.step } })
    // Taking the call is the first response (R28)
    if (c.kind === 'incident') await answerIncident(c.subject.split(':')[1]!, userId)
    if (c.kind === 'field_report') await answerReport(c.subject.split(':')[1]!, userId)
    return { mine: true, by: 'You', title: c.title }
  }
  const [was] = await db.select().from(dutyCall).where(eq(dutyCall.id, callId)).limit(1)
  if (!was) throw createError({ statusCode: 404, statusMessage: 'No such call' })
  if (was.status === 'over') throw createError({ statusCode: 409, statusMessage: 'It sorted itself: there is nothing to do.' })
  return { mine: was.takenBy === userId, by: was.takenBy === userId ? 'You' : await whoTook(was.takenBy), title: was.title }
}

/** Whose number a tap came from, while they are on the roster */
export async function dutyPersonAt(phone: string): Promise<string | null> {
  const [p] = await getAdminDB().select({ id: dutyPerson.id }).from(dutyPerson).where(and(eq(dutyPerson.phone, phone), isNull(dutyPerson.endedAt))).limit(1)
  return p?.id ?? null
}

/** The same from a tap in WhatsApp: whose number it came from, as the roster has it */
export async function takeByTap(personId: string, callId: string): Promise<{ phone: string, text: string } | null> {
  const [p] = await getAdminDB().select().from(dutyPerson).where(eq(dutyPerson.id, personId)).limit(1)
  if (!p?.userId || !p.phone || p.endedAt || !(await mayBeOn()).some(x => x.id === p.userId)) return null
  try {
    const r = await takeCall(callId, p.userId, 'whatsapp')
    return { phone: p.phone, text: r.mine ? `Thank you, it's yours: ${r.title}. Nobody else is called.` : `${r.by} has it already. Thank you.` }
  }
  catch (e) {
    return { phone: p.phone, text: (e as { statusCode?: number }).statusCode === 409 ? 'It sorted itself: there is nothing to do.' : 'I can\'t find that call any more.' }
  }
}

/** The latest call about something, and who took it (#1108) */
export async function lastCall(subject: string, kind: CallKind): Promise<{ status: string, takenBy: string | null } | null> {
  const [c] = await getAdminDB().select({ status: dutyCall.status, takenBy: dutyCall.takenBy }).from(dutyCall).where(and(eq(dutyCall.subject, subject), eq(dutyCall.kind, kind))).orderBy(desc(dutyCall.createdAt)).limit(1)
  return c ?? null
}

/** What it was about is sorted: nobody else is called, and one nobody answered is off the board */
export async function endCalls(subject: string, kind?: CallKind): Promise<number> {
  const rows = await getAdminDB().update(dutyCall).set({ status: 'over', nextAt: null }).where(and(eq(dutyCall.subject, subject), inArray(dutyCall.status, ['calling', 'nobody']), ...(kind ? [eq(dutyCall.kind, kind)] : []))).returning()
  for (const c of rows) await trace({ action: 'tripdays.call_over', level: 'platform', subject: { type: 'duty_call', id: c.id }, facts: { ...factsOf(c), calls: c.step } })
  return rows.length
}
