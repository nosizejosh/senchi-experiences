import { eq, sql } from 'drizzle-orm'
import { ruleRun } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { sendToPhone, type LogTarget } from '~~/server/utils/messageLog'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { trace } from '../../../activity/server/utils/trace'
import { emailOnce, oneEmail, ownerEmails, phoneOnce } from '../../../booking/server/utils/sendOnce'
import { answerBy, shortDay } from '../../../booking/shared/utils/partnerPortal'
import { receiptSettings } from '../../../booking/shared/utils/receipt'
import { ruleLimits } from '../../../rules/server/utils/rulebook'
import { ruleClockWords } from '../../../shared/shared/utils/ruleSettings'
import { TRIP_DAY_RULES } from '../../shared/utils/tripDayRules'
import { chaseMessage, driverAskMessage, staffRingMessage } from '../../shared/utils/tripDayWords'
import { accraDay, dayStop, isPickup, waitsForAnswer, type DayStop } from './dayStops'
import { endCalls, startCall, stillNeeded, type CallKind } from './dutyCalls'
import { next } from './followUps'
import { standInsFor } from './standIns'
import { driverOf, withTheGuest } from './tripDrivers'

/**
 * What the playbooks of R26 and R27 do (#1112, D474): ask the partner that has
 * the stop again, get its driver to the guest, call whoever is on duty. Each
 * writes only to who is on that stop already or on the roster: the partner's
 * own number and owners, the booking's own guest, 82Brands' own people. None
 * takes an address, a number or words from whoever calls it.
 */
export interface Chase { will: string, nothing?: string }
export type ChaseKind = 'partner' | 'driver'
const when = (s: DayStop) => `${shortDay(s.onDate)}${s.startTime ? `, ${s.startTime}` : ''}`

/** Which stop, in words for a task and a call: never a guest */
export async function stopName(lineId: string): Promise<string> {
  const s = await dayStop(lineId)
  if (!s) throw createError({ statusCode: 404, statusMessage: 'That stop isn\'t on a booking any more.' })
  return `${s.label}, ${when(s)} (${s.runBy}, ${s.code})`
}

export async function chaseReady(lineId: string, kind: ChaseKind): Promise<Chase> {
  const s = await dayStop(lineId)
  if (!s) return { will: '', nothing: 'That stop isn\'t on a booking any more.' }
  const { chaseMinutes, chaseTimes } = await rulesNow(TRIP_DAY_RULES)
  const whom = s.phone || s.hasLogin ? s.runBy : `the host's own people, who ring ${s.runBy}`
  const again = `again every ${chaseMinutes} minutes until it comes, ${chaseTimes} times at most`
  if (kind === 'partner') return waitsForAnswer(s) ? { will: `${whom} ${s.phone || s.hasLogin ? 'is' : 'are'} asked for a yes or no by ${answerBy(s.dueAt!)}, ${again}.` } : { will: '', nothing: 'It has been answered, or its time to answer has run out.' }
  if (!isPickup(s) || s.onDate < accraDay()) return { will: '', nothing: 'This pick-up isn\'t going ahead.' }
  const d = await driverOf(lineId)
  if (withTheGuest(d)) return { will: '', nothing: 'The guest has the driver\'s details.' }
  return { will: d ? 'The guest is sent the driver\'s name, number and car.' : `${whom} ${s.phone || s.hasLogin ? 'is' : 'are'} asked who is driving, ${again}. The guest hears as soon as we know.` }
}

/** Sends one, the `n`th for this stop */
async function ask(s: DayStop, kind: ChaseKind, n: string): Promise<void> {
  const r = receiptSettings()
  const now = new Date()
  const words = { lineId: s.lineId, code: s.code, label: s.label, onDate: s.onDate, startTime: s.startTime, units: s.units, unitLabel: s.unitLabel, surprise: s.surprise, brand: r.brand, slug: s.runBySlug, base: r.base }
  const { by: detailsBy } = await ruleLimits('R27')
  const by = kind === 'partner' ? answerBy(s.dueAt!, now) : ruleClockWords(Number(detailsBy))
  const m = kind === 'partner' ? chaseMessage({ ...words, dueAt: s.dueAt! }, now) : driverAskMessage({ ...words, by })
  const target: LogTarget & { bookingId: string } = { bookingId: s.bookingId, code: s.code, audience: 'partner', kind: kind === 'partner' ? 'partner_chase' : 'driver_ask', subject: `${s.lineId}:${s.onDate}:${s.startTime}:${n}`, lineId: s.lineId }
  const said: string[] = []
  if (s.phone) said.push((await phoneOnce(target, () => sendToPhone(target, s.phone, m.template, m.sms))).tried ?? '')
  // One with no login hears by phone alone, and the host's people are asked to ring as well: they are who can record it
  const email = s.own || s.hasLogin
    ? await emailOnce(target, async () => oneEmail(r, await ownerEmails(s.runById), m, `${target.kind}-${target.subject}`)())
    : await emailOnce({ ...target, audience: 'staff' }, async () => oneEmail(r, await ownerEmails(s.hostId), staffRingMessage({ ...words, hostSlug: s.hostSlug, partner: s.runBy, what: kind === 'partner' ? 'answer' : 'driver', by }), `${target.kind}-staff-${target.subject}`)())
  if (email.tried) said.push(`email ${email.tried}`)
  const tried = said.filter(Boolean)
  if (tried.length) await trace({ action: 'tripdays.chased', subject: { type: 'booking', id: s.code }, outcome: tried.some(x => /sent|held/.test(x)) ? 'success' : 'failure', facts: { line: s.lineId, kind, partner: s.own ? null : s.runById }, words: { about: tried.join('; ') } })
}

/** Whether the run that asked for this still stands: not undone, not over */
const runStands = async (runId: string) => {
  const [r] = await getAdminDB().select({ status: ruleRun.status, endedAt: ruleRun.endedAt }).from(ruleRun).where(eq(ruleRun.id, runId)).limit(1)
  return !!r && !r.endedAt && ['acting', 'done'].includes(r.status)
}

/** A playbook's chase number `n`, and the job for the next. Stops by itself: answered, sent, undone, or asked as often as the settings say */
export async function chaseNow(lineId: string, kind: ChaseKind, runId: string, n = 1): Promise<string> {
  if (n > 1 && !await runStands(runId)) return 'It was stopped.'
  const ready = await chaseReady(lineId, kind)
  if (ready.nothing) return ready.nothing
  const s = (await dayStop(lineId))!
  const d = kind === 'driver' ? await driverOf(lineId) : null
  if (d) {
    await next({ do: 'tell-driver', line: lineId, version: d.version })
    return 'The driver\'s details are on their way to the guest.'
  }
  // The run in the name: a new breach asks again, and a job run twice doesn't
  await ask(s, kind, `${runId.slice(-12)}-${n}`)
  const { chaseMinutes, chaseTimes } = await rulesNow(TRIP_DAY_RULES)
  if (n < chaseTimes) await next({ do: 'chase', line: lineId, n: n + 1, run: runId }, chaseMinutes * 60)
  return kind === 'partner' ? `${s.runBy} was asked again.` : `${s.runBy} was asked who is driving.`
}
/** The same job, when its time comes: which of the two it is, the run says */
export async function chaseAgain(lineId: string, runId: string, n: number): Promise<string> {
  const [r] = await getAdminDB().select({ action: ruleRun.action }).from(ruleRun).where(eq(ruleRun.id, runId)).limit(1)
  return r ? chaseNow(lineId, r.action === 'chase_driver' ? 'driver' : 'partner', runId, n) : 'It was stopped.'
}

/** Somebody on duty asks again themselves. Not within some minutes of the last time, whoever or whatever that was */
export async function chaseByHand(lineId: string, kind: ChaseKind, userId: string): Promise<string> {
  const ready = await chaseReady(lineId, kind)
  if (ready.nothing) throw createError({ statusCode: 409, statusMessage: ready.nothing })
  if (kind === 'driver' && await driverOf(lineId)) throw createError({ statusCode: 409, statusMessage: 'The driver is known: it is on its way to the guest.' })
  const { handMinutes } = await rulesNow(TRIP_DAY_RULES)
  const name = kind === 'partner' ? 'partner_chase' : 'driver_ask'
  const db = getAdminDB()
  // One at a time for a stop, so two people on duty at once send one
  const stamp = await db.transaction(async (tx) => {
    await tx.execute(sql`select id from booking_line where id = ${lineId}::uuid for update`)
    const [last] = (await tx.execute(sql`select max(created_at) as at from message_log where kind = ${name} and line_id = ${lineId}::uuid`)).rows as Array<{ at: string | Date | null }>
    if (last?.at && Date.now() - new Date(last.at).getTime() < handMinutes * 60_000) throw createError({ statusCode: 409, statusMessage: `They were asked less than ${handMinutes} minutes ago. Ring them instead, or wait a little.` })
    return Math.floor(Date.now() / (handMinutes * 60_000))
  })
  const s = (await dayStop(lineId))!
  if (!s.phone && !s.hasLogin && !(await ownerEmails(s.hostId)).length) throw createError({ statusCode: 409, statusMessage: `${s.runBy} has no number or login here. Add its number on its page, or ring it.` })
  await ask(s, kind, `hand-${stamp}`)
  await trace({ action: 'tripdays.asked_by_hand', userId, subject: { type: 'booking', id: s.code }, facts: { line: lineId, kind } })
  return `${s.runBy} was asked again.`
}

const CALL_FOR = { partner: 'stop_unconfirmed', driver: 'driver_missing' } as const satisfies Record<ChaseKind, CallKind>
export async function callReady(lineId: string, kind: ChaseKind): Promise<Chase> {
  const about = { kind: CALL_FOR[kind], subject: `stop:${lineId}` }
  if (!await stillNeeded(about)) return { will: '', nothing: kind === 'partner' ? 'It has been answered, or its time to answer has run out.' : 'The guest has the driver\'s details.' }
  const { callMinutes, callRounds } = await rulesNow(TRIP_DAY_RULES)
  return { will: `Whoever is on duty is called by WhatsApp or text, the next person after ${callMinutes} minutes, everyone ${callRounds} times, until somebody has it.` }
}
/** Calls whoever is on duty about a stop, with how many could stand in for it */
export async function callAbout(lineId: string, kind: ChaseKind): Promise<string> {
  const s = await dayStop(lineId)
  if (!s) return 'That stop isn\'t on a booking any more.'
  const others = kind === 'partner' ? await standInsFor(s) : []
  const could = kind === 'driver' ? '' : others.length ? ` Could stand in: ${others.map(o => `${o.name}${o.time ? ` at ${o.time}` : ''} (${o.partner})`).join(', ')}.` : ' No partner tried in person has room that day.'
  const r = await startCall({
    kind: CALL_FOR[kind], subject: `stop:${lineId}`, bookingId: s.bookingId,
    title: kind === 'partner' ? `${s.label} has no yes yet` : `${s.label} has no driver yet`,
    what: `${s.code}, ${when(s)}, ${s.runBy}.${could}`.slice(0, 380)
  })
  return r.started ? 'Whoever is on duty is being called.' : 'Somebody is being called about it already.'
}
/** Nobody else is called about it */
export const stopCalling = async (lineId: string, kind: ChaseKind): Promise<number> => endCalls(`stop:${lineId}`, CALL_FOR[kind])
