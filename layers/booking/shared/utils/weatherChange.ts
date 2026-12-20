/**
 * Weather changes (#590, D261): a weather-hit outdoor stop moved to the next
 * day, or swapped for an indoor stop of the same host. The rules the server,
 * the booking page and the partner's screens share. Pure, unit-tested in
 * tests/unit/booking/weather-change.test.ts. Money is in pesewas; Ghana is
 * on GMT, so a date is the UTC date.
 */
import { refundPercent, LAUNCH_TERMS, type RefundTier } from '../../../catalogue/shared/utils/cancellation'
import { addDaysIso } from '../../../catalogue/shared/utils/quote'
import { WEATHER_RULES, type WeatherRules } from './weatherRules'

export type ChangeKind = 'next_day' | 'swap'
export type ChangeStatus = 'asked' | 'declined' | 'held' | 'applied' | 'ended'

/** A change still waiting: for answers, or for the guest to pay */
export const CHANGE_OPEN: readonly ChangeStatus[] = ['asked', 'held']

/** Bookings that are going ahead (as D181's move): only these can ask */
export const CHANGE_STATUSES = ['confirmed', 'balance_due', 'paid'] as const

/** The kinds of stop a swap may be (the kinds a planner offers for an activity slot) */
export const SWAP_KINDS = ['experience', 'meal', 'day_pass'] as const

/** At most this many swaps are offered, unless System → Weather says otherwise (D268) */
export const MAX_SWAPS = WEATHER_RULES.defaults.maxSwaps

const HOUR = 3_600_000

/**
 * Why a stop can't be changed, in the guest's words; null when it can. The
 * booking must be going ahead and not being paid; the stop outdoors, over the
 * line, not on or after its day, with no other change or D181 move waiting.
 */
export function cantChange(o: {
  status: string
  holdLive: boolean
  split: boolean
  onDate: string
  today: string
  outdoors: boolean
  over: boolean
  openChange: boolean
  moveWaiting: boolean
  /** Groups paying in shares are offered changes (System → Weather; off until #642) */
  sharesOn?: boolean
}): string | null {
  if (o.holdLive || o.status === 'awaiting_payment') return 'Your booking is being paid right now. Try again once that\'s done.'
  if (!(CHANGE_STATUSES as readonly string[]).includes(o.status)) return 'This booking isn\'t going ahead, so nothing can change.'
  // A group paying in shares: who pays the difference is the organiser's call, so a person arranges it (D261, for now)
  if (o.split && !o.sharesOn) return 'Your group pays in shares, so ask us and we\'ll arrange a change.'
  if (!o.outdoors || !o.over) return 'Changes are for outdoor stops whose forecast crosses the partner\'s line.'
  if (o.onDate <= o.today) return 'The day has started: ask us to change anything now.'
  if (o.openChange) return 'A change is already asked for this stop. I\'ll show the answer here.'
  if (o.moveWaiting) return 'A move to another time is already asked for this stop. I\'ll show the answer here.'
  return null
}

export type NextDay =
  | { kind: 'within', toDay: number }
  | { kind: 'extend', toDay: number }

/**
 * Where "the next day" goes (D261). Inside a trip of several days, the
 * stop's next day. On the trip's last day, only with a stay whose next night
 * is free: one more night, and the trip ends a day later. A day trip with no
 * stay gets none (moving the whole day is staff's Change the date, D145).
 * A stop moves to the next day at most `maxMoves` times (System → Weather,
 * D268; once by default: no chains); 0 turns the next day off.
 */
export function nextDayOf(o: { day: number, nights: number | null, hasStay: boolean, moves: number, maxMoves?: number }): NextDay | null {
  if (o.moves >= (o.maxMoves ?? WEATHER_RULES.defaults.nextDayMoves)) return null
  const last = o.nights ?? 0
  if (o.day < last) return { kind: 'within', toDay: o.day + 1 }
  if (o.hasStay && last > 0) return { kind: 'extend', toDay: o.day + 1 }
  return null
}

/** Whole days from `today` to `date` */
export const daysUntil = (date: string, today: string) => Math.floor((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000)

/**
 * What the dropped stop's own terms return for it on `today` (D84's line
 * rule, `cancellationRefund()`): the stop's price as paid (an offer code
 * shrinks every stop alike), less what its terms keep (rounded up, as a
 * cancellation keeps). Its own terms, else the booking's policy, else the
 * launch terms it was booked under (#659), else as built. Days count to the trip's first day, as a cancellation does.
 */
export function droppedRefund(o: { amountPesewas: number | null, terms: RefundTier[] | null, policy: RefundTier[] | null, /** The launch terms the booking was made under (#659) */ launchTerms?: RefundTier[] | null, tripDate: string, today: string, totalPesewas: number | null, discountPesewas: number }): number {
  if (!o.amountPesewas) return 0
  const paid = o.discountPesewas > 0 && o.totalPesewas != null && o.totalPesewas + o.discountPesewas > 0
    ? Math.floor(o.amountPesewas * o.totalPesewas / (o.totalPesewas + o.discountPesewas))
    : o.amountPesewas
  const tiers = o.terms?.length ? o.terms : o.policy?.length ? o.policy : o.launchTerms?.length ? o.launchTerms : LAUNCH_TERMS
  const back = refundPercent(tiers, daysUntil(o.tripDate, o.today))
  const kept = Math.ceil(paid * (100 - back) / 100)
  return Math.max(0, paid - kept)
}

/**
 * What a swap gives back for the dropped stop under System → Weather (D268):
 * its own terms on the day (`droppedRefund()`, the default), always the
 * whole of what was paid for it (the host bears what its terms would keep),
 * or a set percentage of it (rounded down). The dropped partner's payout
 * follows its terms whatever the guest gets back.
 */
export function swapRefund(o: Parameters<typeof droppedRefund>[0], rules: Pick<WeatherRules, 'swapRefund' | 'swapRefundPercent'> = WEATHER_RULES.defaults): number {
  if (rules.swapRefund === 'terms') return droppedRefund(o)
  const paid = droppedRefund({ ...o, terms: [{ minDaysBefore: -36_500, refundPercent: 100 }], policy: null }) // every day back in full: what was paid for it
  return rules.swapRefund === 'full' ? paid : Math.floor(paid * rules.swapRefundPercent / 100)
}

export interface ChangeMoney {
  totalAfterPesewas: number
  /** added − refund: above 0 the guest owes it, below 0 they're owed it */
  differencePesewas: number
  /** Paid to keep the change (before it applies) */
  payPesewas: number
  /** Sent back once it applies: never more than they paid above the new total */
  backPesewas: number
}

/**
 * The money of a change (D261): difference = what's added − what the dropped
 * stop's terms return, so the new total is the old one plus the difference.
 * More: the guest pays the difference before it applies. Less: what they
 * paid above the new total goes back, up to the difference; on a booking
 * still to be paid in full, the rest comes off what's left to pay. A total
 * never drops below a cedi.
 */
export function changeMoney(o: { totalBeforePesewas: number, addedPesewas: number, refundPesewas: number, netPaidPesewas: number }): ChangeMoney {
  const differencePesewas = o.addedPesewas - o.refundPesewas
  const totalAfterPesewas = Math.max(100, o.totalBeforePesewas + differencePesewas)
  const payPesewas = differencePesewas > 0 ? differencePesewas : 0
  const backPesewas = differencePesewas < 0 ? Math.min(-differencePesewas, Math.max(0, o.netPaidPesewas - totalAfterPesewas)) : 0
  return { totalAfterPesewas, differencePesewas, payPesewas, backPesewas }
}

/**
 * How long the new places are held for the guest to pay (D261): the earlier
 * of `payHours` after the last yes and `beforeStopHours` before the new stop
 * starts, and never later than `beforeStopHours` before the stop as it
 * stands (D261: "never on the stop's day", so a guest can't wait to see the
 * weather and pay after it). 24 and 2 hours unless System → Weather says
 * otherwise (D268); a change keeps the hours it was asked under. Null when
 * that's already past (the change can't be held).
 */
export function changeDeadline(lastYes: Date, toDate: string, toTime: string, fromDate: string = toDate, fromTime: string = toTime, rules: Pick<WeatherRules, 'payHours' | 'beforeStopHours'> = WEATHER_RULES.defaults): Date | null {
  const start = Date.parse(`${toDate}T${toTime || '00:00'}:00Z`)
  const was = Date.parse(`${fromDate}T${fromTime || '00:00'}:00Z`)
  const before = rules.beforeStopHours * HOUR
  const until = Math.min(lastYes.getTime() + rules.payHours * HOUR, start - before, was - before)
  return until > lastYes.getTime() ? new Date(until) : null
}

/**
 * The swaps to offer (D261): up to `max` (three unless System → Weather says
 * otherwise, D268; 0 for none), closest in price to the dropped stop first,
 * then the cheaper, then by name. Each must have room at the stop's time
 * that day and a price.
 */
export function pickSwaps<T extends { slug: string, name: string, pricePesewas: number | null, room: boolean }>(candidates: T[], droppedPesewas: number, max: number = MAX_SWAPS): T[] {
  return candidates
    .filter(c => c.room && c.pricePesewas != null)
    .sort((a, b) => Math.abs(a.pricePesewas! - droppedPesewas) - Math.abs(b.pricePesewas! - droppedPesewas) || a.pricePesewas! - b.pricePesewas! || a.name.localeCompare(b.name))
    .slice(0, max)
}

export interface Answer { organizationId: string, answer: 'yes' | 'no' | null }

/** Where the asks stand: one no ends it; every yes holds it; otherwise it waits */
export function answersState(suppliers: Answer[]): 'declined' | 'all_yes' | 'waiting' {
  if (suppliers.some(s => s.answer === 'no')) return 'declined'
  return suppliers.length && suppliers.every(s => s.answer === 'yes') ? 'all_yes' : 'waiting'
}

/** "GH₵704" or "GH₵704.50" */
export function ghCedis(pesewas: number): string {
  const c = Math.abs(pesewas) / 100
  return `GH₵${Number.isInteger(c) ? c.toLocaleString('en-GB') : c.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

/** The money of a choice in a few words, as the card shows it */
export function differenceWords(differencePesewas: number): string {
  if (differencePesewas > 0) return `${ghCedis(differencePesewas)} more`
  if (differencePesewas < 0) return `${ghCedis(differencePesewas)} less`
  return 'The same price'
}

/** "Fri 14 Mar 14:00" */
export function whenWords(date: string, time: string): string {
  const d = new Date(`${date}T00:00:00Z`)
  return `${d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })}${time ? ` ${time}` : ''}`
}

/** "Dodi World and Senchi Retreat", "A, B and C" */
export function names(list: string[]): string {
  const u = [...new Set(list)]
  return u.length <= 1 ? (u[0] ?? '') : `${u.slice(0, -1).join(', ')} and ${u.at(-1)}`
}

export interface ChangeSummary {
  kind: ChangeKind
  label: string
  fromDate: string
  fromTime: string
  toDate: string
  toTime: string
  extraNight: boolean
  swapLabel: string | null
}

/** What the change does, in one line: "Island cruise to Mon 15 Mar 14:00, with one more night" or "Island cruise swapped for Cooking class, Sun 14 Mar 14:00" */
export function changeWords(c: ChangeSummary): string {
  return c.kind === 'swap'
    ? `${c.label} swapped for ${c.swapLabel}, ${whenWords(c.toDate, c.toTime)}`
    : `${c.label} moved to ${whenWords(c.toDate, c.toTime)}${c.extraNight ? ', with one more night' : ''}`
}

/**
 * A supplier's notice of a change ask (D261): what they're asked for, and
 * the link to answer; no guest details. A surprise says so first (D180).
 * `staffFor` names the partner staff must call (a partner with no login), or
 * null when the host runs the stop itself.
 */
export function changeAskNotice(a: { role: 'stop' | 'stay' | 'swap', change: ChangeSummary, code: string, link: string, appName: string, surprise?: boolean, staffFor?: string | null }): { subject: string, text: string, sms: string } {
  const c = a.change
  const what = a.role === 'stay'
    ? `one more night for the booking, the night of ${whenWords(addDaysIso(c.toDate, -1), '')}`
    : a.role === 'swap'
      ? `${c.swapLabel} on ${whenWords(c.toDate, c.toTime)}, instead of ${c.label}`
      : `${c.label} on ${whenWords(c.toDate, c.toTime)} instead of ${whenWords(c.fromDate, c.fromTime)}`
  const subject = `${a.surprise ? 'Surprise · ' : ''}Weather change: ${a.role === 'stay' ? 'one more night' : a.role === 'swap' ? `${c.swapLabel} instead` : `move ${c.label} to the next day`}? (${a.code})`
  const staff = a.staffFor !== undefined
  return {
    subject,
    text: [
      ...(a.surprise ? [staff ? 'It\'s a SURPRISE: tell the partner when you call, and don\'t contact the person it\'s for.' : 'It\'s a SURPRISE: don\'t contact the person it\'s for. Reply only through us.', ''] : []),
      `Because of the forecast, the guest asks for ${what}.`,
      staff
        ? (a.staffFor ? `${a.staffFor} can't answer here yet: call them, then record their yes or no on the booking before the day:` : 'You run this: record your yes or no on the booking before the day:')
        : 'Nothing changes unless you say yes, and nothing is charged until everyone involved says yes. Please answer before the day:',
      a.link,
      '',
      `Booking ${a.code}.`,
      a.appName
    ].join('\n'),
    sms: `${a.appName}: weather.${a.surprise ? ' SURPRISE: don\'t contact the person it\'s for.' : ''} ${a.role === 'stay' ? 'One more night' : a.role === 'swap' ? `${c.swapLabel} ${whenWords(c.toDate, c.toTime)}` : `${c.label} ${whenWords(c.toDate, c.toTime)}`}? ${a.code}. ${a.link}`
  }
}

/**
 * The guest's message for each step of a change (D261): the ask sent, each
 * answer, the hold with its pay-by time, applied, ended unpaid (or the places
 * gone), a no, and the refund sent. Plain words and the booking link.
 */
export function changeGuestMessage(a: {
  kind: 'asked' | 'answer' | 'declined' | 'held' | 'applied' | 'ended' | 'refund_sent'
  change: ChangeSummary
  suppliers: string[]
  supplier?: string
  answer?: 'yes' | 'no'
  payPesewas: number
  backPesewas: number
  holdUntil?: Date | null
  endedReason?: string | null
  link: string
  appName: string
}): { subject: string, text: string, sms: string } {
  const c = a.change
  const what = changeWords(c)
  const until = a.holdUntil ? a.holdUntil.toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Accra' }) : ''
  const kept = `${c.label} stays on ${whenWords(c.fromDate, c.fromTime)}`
  let subject: string
  let line: string
  let sms: string
  switch (a.kind) {
    case 'asked':
      subject = `Asked: ${what}`
      line = `I've asked ${names(a.suppliers)} for this: ${what}. Nothing moves or is charged until ${a.suppliers.length > 1 ? 'they all' : 'they'} say yes, and your plan stays as it is until then.`
      sms = `${a.appName}: asked ${names(a.suppliers)}: ${what}. Nothing changes until they say yes.`
      break
    case 'answer':
      subject = `${a.supplier} said ${a.answer}: ${c.label}`
      line = `${a.supplier} said yes to ${what}. I'm waiting for the others; nothing is charged until everyone says yes.`
      sms = `${a.appName}: ${a.supplier} said yes. Waiting for the others.`
      break
    case 'declined':
      subject = `${kept}`
      line = `${a.supplier ?? 'A partner'} can't do it, so ${kept}. Nothing was charged. Ask us if you'd like to change anything else.`
      sms = `${a.appName}: ${a.supplier ?? 'A partner'} can't do it; ${kept}. Nothing charged.`
      break
    case 'held':
      subject = `Held for you until ${until}: pay ${ghCedis(a.payPesewas)} to keep it`
      line = `Everyone said yes to ${what}. It's held for you until ${until}: pay ${ghCedis(a.payPesewas)} on your booking page to keep it. Not paid by then? ${kept}, nothing is charged, and the places go back.`
      sms = `${a.appName}: yes to ${what}. Pay ${ghCedis(a.payPesewas)} by ${until} to keep it.`
      break
    case 'applied':
      subject = `Changed: ${what}`
      line = a.backPesewas > 0
        ? `Done: ${what}. ${ghCedis(a.backPesewas)} goes back to you by the terms; I'll tell you when it's on its way.`
        : `Done: ${what}. Your booking page shows the new plan.`
      sms = `${a.appName}: done, ${what}.${a.backPesewas > 0 ? ` ${ghCedis(a.backPesewas)} back to you.` : ''}`
      break
    case 'ended':
      subject = kept
      line = a.endedReason === 'unpaid'
        ? `The time to pay ran out, so ${kept}. Nothing was charged and the places went back.`
        : a.endedReason === 'day_started'
          ? `The day came before everyone could answer, so ${kept}. Nothing was charged.`
          : a.endedReason === 'booking_ended'
            ? `Your booking has ended, so this change won't happen. Nothing was charged for it.`
            : `The places went before everyone answered, so ${kept}. Nothing was charged.`
      sms = `${a.appName}: ${kept}; nothing charged.`
      break
    default:
      subject = `${ghCedis(a.backPesewas)} on its way back to you`
      line = `${ghCedis(a.backPesewas)} is on its way back to how you paid, for ${what}. It usually takes 1 to 3 days.`
      sms = `${a.appName}: ${ghCedis(a.backPesewas)} on its way back to you.`
  }
  return {
    subject,
    text: [line, '', `Your booking: ${a.link}`, '', a.appName].join('\n'),
    sms: `${sms} ${a.link}`
  }
}

/** A weather change as the guest's booking page gets it: no partner ids or rates */
export interface GuestChange { id: string, product: string, day: number, label: string, kind: ChangeKind, status: string, endedReason: string | null, toDate: string, toTime: string, extraNight: boolean, swapLabel: string | null, differencePesewas: number, payPesewas: number, backPesewas: number, holdUntil: string | null, refundSent: boolean, suppliers: Array<{ name: string, role: string, answer: string | null }> }
/** The priced choices for one stop, as the booking page gets them */
export interface GuestOffers {
  why: string | null
  nextDay: { toDate: string, toTime: string, extraNight: boolean, stayLabel: string | null, rainMm: number | null, windKmh: number | null, differencePesewas: number, suppliers: string[] } | null
  nextDayWhy: string | null
  swaps: Array<{ product: string, label: string, toTime: string, differencePesewas: number, refundPesewas: number, supplier: string }>
}

