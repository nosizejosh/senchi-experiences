/**
 * A scout's day out (#1108, D496): in, with where they are going and when
 * they will be back, and out again. Pure; unit-tested in
 * tests/unit/field/check-ins.test.ts. Days and times are Ghana's (UTC).
 */
import { normalisePhone } from '../../../themes/shared/utils/contact'
import { isPin, phoneTime, type Pin } from './scouts'

export const CHECK_IN_LIMITS = { going: 200, hoursOut: 24 } as const

export interface CheckInInput {
  /** The phone's, so one sent twice is one */
  id: string
  going: string
  /** Where to ring them if they don't come back */
  phone: string
  /** Where they are as they check in; null when the phone couldn't say */
  where: Pin | null
  at: string
  backBy: string
}
export function checkCheckIn(c: Omit<CheckInInput, 'id'>): { fields: Omit<CheckInInput, 'id' | 'at' | 'backBy'> } | { problem: string } {
  const going = c.going.replace(/\s+/g, ' ').trim()
  if (going.length < 2) return { problem: 'Say where you are going.' }
  if (going.length > CHECK_IN_LIMITS.going) return { problem: `Keep where you are going under ${CHECK_IN_LIMITS.going} characters.` }
  const phone = normalisePhone(c.phone)
  if (!phone) return { problem: 'Give a number we can ring you on, like 024 123 4567.' }
  if (c.where && !isPin(c.where)) return { problem: 'That isn\'t a place. Check in again.' }
  const [at, back] = [Date.parse(c.at), Date.parse(c.backBy)]
  if (!Number.isFinite(back) || !Number.isFinite(at) || back <= at) return { problem: 'Choose a time back that is later than now.' }
  if (back - at > CHECK_IN_LIMITS.hoursOut * 3_600_000) return { problem: `Check in for ${CHECK_IN_LIMITS.hoursOut} hours at most.` }
  return { fields: { going, phone, where: c.where ? { lat: c.where.lat, lng: c.where.lng } : null } }
}

/** "18:00" typed on the form, as a moment: today's, or tomorrow's when that has passed (out past midnight). Null when it isn't a time */
export function backByFrom(time: string, now: Date): Date | null {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time)
  if (!m) return null
  const at = new Date(now)
  at.setUTCHours(Number(m[1]), Number(m[2]), 0, 0)
  if (at <= now) at.setUTCDate(at.getUTCDate() + 1)
  return at
}
/** What the form starts with: the setting's time, or two hours from now once that is too near */
export function offeredBack(minutes: number, now: Date): string {
  const at = new Date(now)
  at.setUTCHours(0, minutes, 0, 0)
  if (at.getTime() - now.getTime() < 3_600_000) at.setTime(Math.ceil((now.getTime() + 7_200_000) / 900_000) * 900_000)
  return at.toISOString().slice(11, 16)
}

/** When somebody is called: this long after they said, or after their check-in reached us when the signal was gone past then */
export const missedAt = (backBy: Date, reached: Date, graceMinutes: number) => new Date(Math.max(backBy.getTime(), reached.getTime()) + graceMinutes * 60_000)

/** When they went and when they are back, by our clock. A phone whose own is wrong (a day ahead, say) is out for as long as it said, from now: its "18:00" would be a day late */
export function byOurClock(c: Pick<CheckInInput, 'at' | 'backBy'>, now: Date): { inAt: Date, backBy: Date } {
  const inAt = phoneTime(c.at, now)
  return inAt ? { inAt, backBy: new Date(c.backBy) } : { inAt: now, backBy: new Date(now.getTime() + Date.parse(c.backBy) - Date.parse(c.at)) }
}

/** The one they are out on, as their phone shows it. `waiting`: we don't know yet that they are out */
export interface CheckInShown { id: string, going: string, at: string, backBy: string, waiting?: boolean }

/** One the desk is looking at */
export interface DeskCheckIn { id: string, scout: string, phone: string | null, email: string | null, going: string | null, where: Pin | null, at: string, backBy: string, /** Whoever is on duty was called */ missed: boolean }
/** "18:00", or "tomorrow, 01:30" */
export function timeWords(iso: string, now: Date): string {
  const day = iso.slice(0, 10)
  const today = now.toISOString().slice(0, 10)
  const time = iso.slice(11, 16)
  if (day === today) return time
  const days = Math.round((Date.parse(day) - Date.parse(today)) / 86_400_000)
  return `${days === 1 ? 'tomorrow' : days === -1 ? 'yesterday' : new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })}, ${time}`
}
