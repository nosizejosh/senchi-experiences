/**
 * What a scout earned (#1107, D503), kept pure so the tests can run it. All
 * amounts are integer pesewas; days are Accra's. Nothing here moves money.
 * docs/code/91-scout-pay-and-signing.md
 */
import { eraAt, type RuleEra } from '../../../shared/shared/utils/ruleSettings'
import type { ScoutPayRules } from './scoutPayRules'

export type ScoutPayKind = 'base' | 'transport' | 'partner' | 'first_booking' | 'claw_back'
export const CLAW_BACK_WHY = { false_details: 'Details proved false', never_agreed: 'They say they never agreed' } as const
export type ClawBackWhy = keyof typeof CLAW_BACK_WHY
type Eras = RuleEra<ScoutPayRules>[]

/** A day's last moment: a setting changed that day already counts for it */
const endOf = (day: string) => new Date(`${day}T23:59:59.999Z`)
/** The settings a day was earned under, or null when pay was off */
export function payOn(eras: Eras, at: string | Date): ScoutPayRules | null {
  const r = eraAt(eras, typeof at === 'string' ? endOf(at) : at)
  return r.pay === 'on' ? r : null
}

const monthEnd = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10)

export interface MonthEarned { kind: 'base' | 'transport', onDate: string, amountPesewas: number, fieldDays: number }
/**
 * The base, and the transport and data with it, for each month that is over:
 * when the scout was in the field on enough days while pay was on. The
 * settings are the month's last day's. `today` is Accra's.
 */
export function monthsEarned(days: Iterable<string>, eras: Eras, today: string): MonthEarned[] {
  const by = new Map<string, number>()
  for (const day of new Set(days)) if (day.slice(0, 7) < today.slice(0, 7) && payOn(eras, day)) by.set(day.slice(0, 7), (by.get(day.slice(0, 7)) ?? 0) + 1)
  return [...by].sort().flatMap(([month, fieldDays]): MonthEarned[] => {
    const onDate = monthEnd(month)
    const r = payOn(eras, onDate)
    if (!r || fieldDays < r.fieldDays) return []
    return [{ kind: 'base' as const, amountPesewas: r.basePesewas }, { kind: 'transport' as const, amountPesewas: r.transportPesewas }].filter(l => l.amountPesewas > 0).map(l => ({ ...l, onDate, fieldDays }))
  })
}

const daysFrom = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)

/**
 * What a partner's first completed booking earns, or nothing: it came after
 * the fee was earned (a partner who sold with us before wasn't the scout's to
 * bring), inside the days, and while pay was on.
 */
export function firstBookingEarns(b: { doneOn: string, feeOn: string, liveOn: string }, eras: Eras): number {
  const r = payOn(eras, b.doneOn)
  if (!r || b.doneOn < b.feeOn) return 0
  return r.bookingDays && daysFrom(b.liveOn, b.doneOn) > r.bookingDays ? 0 : r.bookingPesewas
}

/** The last day a fee earned on `onDate` can be taken back, by today's setting */
export const clawBackUntil = (onDate: string, days: number) => new Date(Date.parse(`${onDate}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)

/**
 * Which of a scout's lines join a payout that has `already` on it: everything
 * earned, and what is taken back, the oldest first, while the payout never
 * falls below nothing. The rest is taken off the one after.
 */
export function joinPayout<T extends { amountPesewas: number }>(lines: T[], already = 0): T[] {
  const earned = lines.filter(l => l.amountPesewas > 0)
  let left = already + earned.reduce((n, l) => n + l.amountPesewas, 0)
  const back = lines.filter(l => l.amountPesewas < 0 && left + l.amountPesewas >= 0 && ((left += l.amountPesewas), true))
  // With nothing earned and nothing open there is no payout to take it off
  return earned.length || already > 0 ? [...earned, ...back] : []
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const monthName = (day: string) => `${MONTHS[Number(day.slice(5, 7)) - 1]} ${day.slice(0, 4)}`

/** What earned a line, in words. `who` is the partner; null once the business asked to be cleared (D442) */
export function payLineWords(l: { kind: ScoutPayKind, onDate: string, fieldDays: number | null, who: string | null, why: ClawBackWhy | null }): string {
  const who = l.who ?? 'a business since cleared'
  const days = `${l.fieldDays} ${l.fieldDays === 1 ? 'day' : 'days'} in the field`
  if (l.kind === 'base') return `Base for ${monthName(l.onDate)}: ${days}`
  if (l.kind === 'transport') return `Transport and data for ${monthName(l.onDate)}: ${days}`
  if (l.kind === 'partner') return `Verified partner: ${who}`
  if (l.kind === 'first_booking') return `First booking completed: ${who}`
  return `Fee taken back: ${who}. ${CLAW_BACK_WHY[l.why!]}`
}
