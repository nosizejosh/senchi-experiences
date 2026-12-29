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
import type { BrandNames } from '../../../themes/shared/utils/siteBrand'
import { brandLead, brandSignOff } from '../../../themes/shared/utils/siteBrand'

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

/** A message about the weather left half sent or refused is tried again after this long (as `notifyGuest()` takes back a channel a crash left, D148) */
export const TRY_AGAIN_MINUTES = 10
/** …and never past this after its first try: Resend drops a repeat by its key for 24 hours (#839, D361) */
export const TRY_AGAIN_HOURS = 23
/** With the stop's day too close for a day of tries, a person is asked to call after this many minutes of refusals (#949, D398) */
export const CALL_AFTER_MINUTES = 60
/** …too close: a day of tries would end with less than this left before the stop's day, no time to reach someone by day */
export const CALL_ROOM_HOURS = 12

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
  /** Groups paying in shares are offered changes (System → Weather, #642, D288; not by default) */
  sharesOn?: boolean
}): string | null {
  if (o.holdLive || o.status === 'awaiting_payment') return 'Your booking is being paid right now. Try again once that\'s done.'
  if (!(CHANGE_STATUSES as readonly string[]).includes(o.status)) return 'This booking isn\'t going ahead, so nothing can change.'
  // A group paying in shares: not offered unless System → Weather says who pays what is more (D261, #642)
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

/** Why a second stop of the last day can't ask for the next day yet (#901, D397), in the guest's words */
export const nightAskedWhy = (label: string) => `One more night is already asked for with ${label}. Once that's settled, I can ask to move this one too, if there's still time.`

/**
 * Why a change ended, for the guest and staff: `ended_reason`, or that another
 * stop's change had added its night (#901, D397), which is kept on its last step
 */
export const endedWhy = (c: { endedReason: string | null, events: ReadonlyArray<{ kind: string, why?: string }> }): string | null =>
  (c.endedReason && c.events.findLast(e => e.kind === 'ended')?.why) || c.endedReason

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
 * A booking's status once a change applied. A paid one stays paid (#846,
 * D360): what a dearer change adds is paid before it applies and a cheaper one
 * only takes off, so anything short is money given back as a goodwill, which
 * checkout never asks for again. Any other is paid once the trip's own money
 * covers the trip's own total (in-stay orders are paid by themselves, D310).
 */
export function statusAfterChange(o: { status: string, /** Paid in shares: every share is in; null when not split */ sharesIn: boolean | null, paidPesewas: number, owedBackPesewas: number, totalPesewas: number, inStayPesewas: number }): string {
  if (o.status === 'paid') return 'paid'
  const covered = o.sharesIn ?? o.paidPesewas - o.owedBackPesewas >= o.totalPesewas - o.inStayPesewas
  return covered ? 'paid' : o.status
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

/** The earliest of several stops' deadlines, when they move together (#1008, D463): none is waited for past its own. Null when any has passed */
export function earliestDeadline(lastYes: Date, toDate: string, fromDate: string, stops: Array<{ from: string, to: string }>, rules?: Pick<WeatherRules, 'payHours' | 'beforeStopHours'>): Date | null {
  const all = stops.map(s => changeDeadline(lastYes, toDate, s.to, fromDate, s.from, rules))
  return all.some(d => !d) ? null : new Date(Math.min(...all.map(d => d!.getTime())))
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
  /** A moved stop that now takes another number of cars, groups or people than was booked (#828, D359) */
  count?: Count | null
  /** …or the stay, for its one more night */
  nightCount?: Count | null
  /** The stays that get one more night, by name, when the group is in several (#914, D413); none for one stay */
  nightsAt?: string[] | null
  /** What a swap takes, in words (`swapTakes()`): for whoever runs it and staff; the guest isn't told their own number (#900, D412) */
  swapFor?: string | null
  /** The other stops of the last day that move with it, each at its own time (#1008, D463) */
  also?: Array<{ label: string, time: string, count: Count | null }> | null
}

/** What was booked and what it takes now, in words: "1 car", "2 cars" */
export interface Count { from: string, to: string }

/** "now 2 cars (1 car booked)" */
export const nowTakes = (count: Count) => `now ${count.to} (${count.from} booked)`
const countWords = (c: ChangeSummary) => c.kind === 'next_day' && c.count ? `, ${nowTakes(c.count)}` : ''
const nightWords = (c: Pick<ChangeSummary, 'nightCount'>) => c.nightCount ? `, ${nowTakes(c.nightCount)}` : ''
const atStays = (c: Pick<ChangeSummary, 'nightsAt'>) => c.nightsAt?.length ? ` at ${names(c.nightsAt)}` : ''
/** ", with one more night", at which stays when there are several, and the rooms when one now takes another number */
export const oneMoreNight = (c: Pick<ChangeSummary, 'extraNight' | 'nightCount' | 'nightsAt'>) => c.extraNight ? `, with one more night${atStays(c)}${nightWords(c)}` : ''

/** One more night's new numbers in words: a stay's own, or, for a group in several, each that changed by name (#914, D413) */
export function nightCountOf(stays: Array<{ label: string, count: Count | null }>): Count | null {
  const moved = stays.filter((s): s is { label: string, count: Count } => !!s.count)
  if (!moved.length || stays.length === 1) return moved[0]?.count ?? null
  const say = (k: keyof Count) => names(moved.map(s => `${s.count[k]} at ${s.label}`))
  return { from: say('from'), to: say('to') }
}

/**
 * How many a swap is for, as its supplier is asked (#900, D412): "4 people";
 * "1 group (4 people)", since a group or a car alone doesn't say how many
 * come; "6 people (4 coming)" where its price has a minimum.
 */
export function swapTakes(p: { unitLabel: string | null, units: number | null, priceBasis: string }, people: number): string {
  const come = `${people} ${people === 1 ? 'person' : 'people'}`
  if (!p.unitLabel) return come
  if (p.priceBasis === 'per_person') return p.units == null || p.units === people ? p.unitLabel : `${p.unitLabel} (${people} coming)`
  return `${p.unitLabel} (${come})`
}
const swapFor = (c: Pick<ChangeSummary, 'swapFor'>) => c.swapFor ? ` for ${c.swapFor}` : ''

/**
 * The stays a group sleeps in on the trip's last night (#914, D413), each by
 * its first line. A stay goes on to the end of the trip, except one left out
 * when another got one more night before this: its own words say how many
 * nights it has ("1 room × 2 nights"). Lines in the booking's order, by day.
 */
export function staysOnLastNight<T extends { productSlug: string, day: number, unitLabel: string | null }>(lines: T[], nights: number): T[] {
  const until = (l: T) => {
    const said = Number(/× (\d+) nights?$/.exec(l.unitLabel ?? '')?.[1] ?? 0)
    return said ? l.day + said : nights
  }
  const first = lines.filter((l, i) => lines.findIndex(x => x.productSlug === l.productSlug) === i)
  const there = first.filter(l => lines.some(x => x.productSlug === l.productSlug && until(x) >= nights))
  return there.length ? there : first
}

/** Each supplier's own key in a change's record and its messages (#914): its role, as always, and its organisation too when another before it has the same role (two stays) */
export function supplierKey(suppliers: Array<{ organizationId: string, role: string }>, s: { organizationId: string, role: string }): string {
  return suppliers.find(x => x.role === s.role)?.organizationId === s.organizationId ? s.role : `${s.role}:${s.organizationId}`
}

/** The stops a change is about, by name: "Island cruise", "Island cruise and Forest walk" */
export const stopsLabel = (c: Pick<ChangeSummary, 'label' | 'also'>) => names([c.label, ...(c.also ?? []).map(a => a.label)])
/** Each with its time, when several move together: "Island cruise at 14:00 and Forest walk at 10:00" (#1008) */
const stopsAt = (c: Pick<ChangeSummary, 'label' | 'toTime' | 'count' | 'also'>) =>
  names([{ label: c.label, time: c.toTime, count: c.count }, ...(c.also ?? [])].map(s => `${s.label} at ${s.time}${s.count ? `, ${nowTakes(s.count)}` : ''}`))
/** The stops as they stand: "Island cruise on Sun 14 Mar 14:00", or several with the day once */
export const stopsFrom = (c: Pick<ChangeSummary, 'label' | 'fromDate' | 'fromTime' | 'also'>) =>
  c.also?.length ? `${names([{ label: c.label, time: c.fromTime }, ...c.also].map(s => `${s.label} at ${s.time}`))} on ${whenWords(c.fromDate, '')}` : `${c.label} on ${whenWords(c.fromDate, c.fromTime)}`
/**
 * A change of several stops as one supplier hears it (#1008, D463): its own
 * stops alone, never another partner's. Who has none of them (the stay)
 * hears of the whole.
 */
export function stopsOfSupplier(change: ChangeSummary, stops: Array<{ label: string, time: string, count: Count | null, supplierId?: string }>, organizationId: string): ChangeSummary {
  const [first, ...rest] = stops.filter(s => s.supplierId === organizationId).map(({ label, time, count }) => ({ label, time, count }))
  return first ? { ...change, label: first.label, fromTime: first.time, toTime: first.time, count: first.count, also: rest } : change
}
/** What the guest asked for, as their page says it: "Island cruise on Mon 15 Mar 14:00, with one more night" */
export const nextDayWords = (c: Pick<ChangeSummary, 'label' | 'toDate' | 'toTime' | 'count' | 'also' | 'extraNight' | 'nightCount' | 'nightsAt'>) =>
  `${c.also?.length ? `${stopsAt(c)} on ${whenWords(c.toDate, '')}` : `${c.label} on ${whenWords(c.toDate, c.toTime)}${c.count ? `, ${nowTakes(c.count)}` : ''}`}${oneMoreNight(c)}`

/** What the change does, in one line: "Island cruise to Mon 15 Mar 14:00, with one more night" or "Island cruise swapped for Cooking class, Sun 14 Mar 14:00" */
export function changeWords(c: ChangeSummary): string {
  return c.kind === 'swap'
    ? `${c.label} swapped for ${c.swapLabel}${swapFor(c)}, ${whenWords(c.toDate, c.toTime)}`
    : c.also?.length
      ? `${stopsAt(c)} moved to ${whenWords(c.toDate, '')}${oneMoreNight(c)}`
      : `${c.label} moved to ${whenWords(c.toDate, c.toTime)}${countWords(c)}${oneMoreNight(c)}`
}

/**
 * A supplier's notice of a change ask (D261): what they're asked for, and
 * the link to answer; no guest details. A surprise says so first (D180).
 * `staffFor` names the partner staff must call (a partner with no login), or
 * null when the host runs the stop itself.
 */
export function changeAskNotice(a: { role: 'stop' | 'stay' | 'swap', change: ChangeSummary, code: string, link: string, brand: BrandNames, surprise?: boolean, staffFor?: string | null }): { subject: string, text: string, sms: string, /** The same in a few words, for a text */ short: string, what: string } {
  const c = a.change
  const what = a.role === 'stay'
    ? `one more night${atStays(c)} for the booking, the night of ${whenWords(addDaysIso(c.toDate, -1), '')}${nightWords(c)}`
    : a.role === 'swap'
      ? `${c.swapLabel}${swapFor(c)} on ${whenWords(c.toDate, c.toTime)}, instead of ${c.label}`
      : c.also?.length
        ? `${stopsAt(c)} on ${whenWords(c.toDate, '')} instead of ${whenWords(c.fromDate, '')}`
        : `${c.label} on ${whenWords(c.toDate, c.toTime)} instead of ${whenWords(c.fromDate, c.fromTime)}${countWords(c)}`
  const subject = `${a.surprise ? 'Surprise · ' : ''}Weather change: ${a.role === 'stay' ? 'one more night' : a.role === 'swap' ? `${c.swapLabel} instead` : `move ${stopsLabel(c)} to the next day`}? (${a.code})`
  const staff = a.staffFor !== undefined
  const short = a.role === 'stay' ? `One more night${atStays(c)}${nightWords(c)}` : a.role === 'swap' ? `${c.swapLabel}${swapFor(c)}, ${whenWords(c.toDate, c.toTime)}` : c.also?.length ? `${stopsAt(c)}, ${whenWords(c.toDate, '')}` : `${c.label} ${whenWords(c.toDate, c.toTime)}${countWords(c)}`
  return {
    what,
    short,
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
      brandSignOff(a.brand)
    ].join('\n'),
    sms: `${brandLead(a.brand)}: weather.${a.surprise ? ' SURPRISE: don\'t contact the person it\'s for.' : ''} ${short}? ${a.code}. ${a.link}`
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
  /** Paid in shares (#642, D288): money back goes to each payer */
  shared?: boolean
  /** Each payer pays their part (#642): the organiser's own */
  group?: { yourPesewas: number, youPaid: boolean } | null
  holdUntil?: Date | null
  endedReason?: string | null
  link: string
  brand: BrandNames
}): { subject: string, text: string, sms: string } {
  const c = a.change
  const what = changeWords(c)
  const until = a.holdUntil ? a.holdUntil.toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Accra' }) : ''
  const kept = c.also?.length ? `${stopsLabel(c)} stay on ${whenWords(c.fromDate, '')}` : `${c.label} stays on ${whenWords(c.fromDate, c.fromTime)}`
  let subject: string
  let line: string
  let sms: string
  switch (a.kind) {
    case 'asked':
      subject = `Asked: ${what}`
      line = `I've asked ${names(a.suppliers)} for this: ${what}. Nothing moves or is charged until ${a.suppliers.length > 1 ? 'they all' : 'they'} say yes, and your plan stays as it is until then.`
      sms = `${brandLead(a.brand)}: asked ${names(a.suppliers)}: ${what}. Nothing changes until they say yes.`
      break
    case 'answer':
      subject = `${a.supplier} said ${a.answer}: ${stopsLabel(c)}`
      line = `${a.supplier} said yes to ${what}. I'm waiting for the others; nothing is charged until everyone says yes.`
      sms = `${brandLead(a.brand)}: ${a.supplier} said yes. Waiting for the others.`
      break
    case 'declined':
      subject = `${kept}`
      line = `${a.supplier ?? 'A partner'} can't do it, so ${kept}. Nothing was charged. Ask us if you'd like to change anything else.`
      sms = `${brandLead(a.brand)}: ${a.supplier ?? 'A partner'} can't do it; ${kept}. Nothing charged.`
      break
    case 'held':
      if (a.group) {
        subject = `Held until ${until}: ${a.group.yourPesewas ? `pay your part, ${ghCedis(a.group.yourPesewas)}` : 'the others pay their parts'}`
        line = `Everyone said yes to ${what}. It's held until ${until}, for ${ghCedis(a.payPesewas)} more in all, and each of you pays a part by your share.${a.group.yourPesewas ? ` Yours is ${ghCedis(a.group.yourPesewas)}: pay it on your booking page, where you can also pay for anyone who hasn't.` : ''} I've told the others theirs. If a part is missing by then, ${kept} and every part paid goes back in full.`
        sms = `${brandLead(a.brand)}: yes to ${what}. ${a.group.yourPesewas ? `Pay your part, ${ghCedis(a.group.yourPesewas)},` : 'The others pay their parts'} by ${until} to keep it.`
        break
      }
      subject = `Held for you until ${until}: pay ${ghCedis(a.payPesewas)} to keep it`
      line = `Everyone said yes to ${what}. It's held for you until ${until}: pay ${ghCedis(a.payPesewas)} on your booking page to keep it. Not paid by then? ${kept}, nothing is charged, and the places go back.`
      sms = `${brandLead(a.brand)}: yes to ${what}. Pay ${ghCedis(a.payPesewas)} by ${until} to keep it.`
      break
    case 'applied':
      subject = `Changed: ${what}`
      line = a.backPesewas > 0
        ? `Done: ${what}. ${ghCedis(a.backPesewas)} goes back ${a.shared ? 'to your group by the terms, to each by their share and how they paid' : 'to you by the terms'}; I'll tell you when it's on its way.`
        : `Done: ${what}. Your booking page shows the new plan.`
      sms = `${brandLead(a.brand)}: done, ${what}.${a.backPesewas > 0 ? ` ${ghCedis(a.backPesewas)} back to ${a.shared ? 'your group' : 'you'}.` : ''}`
      break
    case 'ended':
      subject = kept
      line = a.endedReason === 'unpaid'
        ? a.group ? `Not every part came in time, so ${kept}. The places went back, and everyone who paid their part gets it back in full.` : `The time to pay ran out, so ${kept}. Nothing was charged and the places went back.`
        : a.endedReason === 'day_started'
          ? `The day came before everyone could answer, so ${kept}. Nothing was charged.`
          : a.endedReason === 'night_added'
            ? `Your trip has one more night already, with another change, so ${kept} for now. Anything paid for this one goes back in full. You can ask to move it from your booking page, with no other night to pay for.`
          : a.endedReason === 'booking_ended'
            ? `Your booking has ended, so this change won't happen. ${a.group ? 'Any part paid for it goes back in full.' : 'Nothing was charged for it.'}`
            : a.group ? `The places went before the last part was in, so ${kept}. Everyone who paid their part gets it back in full.` : `The places went before everyone answered, so ${kept}. Nothing was charged.`
      sms = `${brandLead(a.brand)}: ${kept}; ${a.group ? 'any part paid goes back' : a.endedReason === 'night_added' ? 'anything paid for it goes back' : 'nothing charged'}.`
      break
    default:
      subject = `${ghCedis(a.backPesewas)} on its way back to ${a.shared ? 'your group' : 'you'}`
      line = `${ghCedis(a.backPesewas)} is on its way back to how ${a.shared ? 'each of you' : 'you'} paid, for ${what}. It usually takes 1 to 3 days.`
      sms = `${brandLead(a.brand)}: ${ghCedis(a.backPesewas)} on its way back to ${a.shared ? 'your group' : 'you'}.`
  }
  return {
    subject,
    text: [line, '', `Your booking: ${a.link}`, '', brandSignOff(a.brand)].join('\n'),
    sms: `${sms} ${a.link}`
  }
}

/**
 * What everyone but the organiser is told when a change waits for each
 * payer's part (#642, D288): what it is, theirs, by when, and what happens if
 * a part is missing. The link is the group's plan, where they pay it.
 */
export function changePartMessage(a: { change: ChangeSummary, firstName: string | null, payPesewas: number, holdUntil: Date, link: string, brand: BrandNames }): { subject: string, text: string, sms: string } {
  const until = a.holdUntil.toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Accra' })
  const what = changeWords(a.change)
  return {
    subject: `Your part of a weather change: ${ghCedis(a.payPesewas)} by ${until}`,
    text: [
      `Hello${a.firstName ? ` ${a.firstName}` : ''},`, '',
      `Because of the weather, your group's organiser asked for ${what}, and everyone who runs it said yes. It costs more, and each of you pays a part by your share: yours is ${ghCedis(a.payPesewas)}, by ${until}.`, '',
      'If a part is missing by then, nothing changes and every part paid goes back in full.', '',
      `Pay it on your group's plan: ${a.link}`, '', brandSignOff(a.brand)
    ].join('\n'),
    sms: `${brandLead(a.brand)}: weather change for your trip: ${what}. Your part is ${ghCedis(a.payPesewas)} by ${until}, or nothing changes. ${a.link}`
  }
}

/** A weather change as the guest's booking page gets it: no partner ids or rates */
export interface GuestChange { id: string, product: string, day: number, label: string, kind: ChangeKind, status: string, endedReason: string | null, toDate: string, toTime: string, extraNight: boolean, swapLabel: string | null, count?: Count | null, nightCount?: Count | null, nightsAt?: string[] | null, /** The other stops that move with it (#1008) */ also?: ChangeSummary['also'], /** On one of those: the stop whose card has the whole change */ with?: string | null, differencePesewas: number, payPesewas: number, backPesewas: number, holdUntil: string | null, refundSent: boolean, /** A booking paid in shares (#642, D288) */ shared?: boolean, group?: { yourPesewas: number, youPaid: boolean, restPesewas: number, paid: number, of: number } | null, suppliers: Array<{ name: string, role: string, answer: string | null }> }
/** The priced choices for one stop, as the booking page gets them */
export interface GuestOffers {
  why: string | null
  /** A booking paid in shares (#642, D288): who pays what is more; null for any other */
  shares?: 'organiser' | 'everyone' | null
  nextDay: { toDate: string, toTime: string, extraNight: boolean, stayLabel: string | null, /** More than one stay gets the night (#914) */ severalStays?: boolean, rainMm: number | null, windKmh: number | null, differencePesewas: number, yourPartPesewas?: number | null, /** The stop, or one more night, now takes another number than was booked (#828, D359) */ count?: Count | null, nightCount?: Count | null, suppliers: string[], /** With the other stops of the last day, in one change (#1008, D463) */ together?: { stops: Array<{ product: string, label: string, toTime: string, count: Count | null }>, differencePesewas: number, yourPartPesewas?: number | null, suppliers: string[] } | null } | null
  nextDayWhy: string | null
  /** Another stop's change is adding the night this one needs (#901, D397): the card says so */
  nextDayWaits?: boolean
  swaps: Array<{ product: string, label: string, toTime: string, differencePesewas: number, refundPesewas: number, yourPartPesewas?: number | null, supplier: string }>
}

/** Who pays what a choice adds, or gets what it saves, after "GH₵120 more" (#642, D288 for a booking paid in shares) */
export function whoPaysWords(o: { differencePesewas: number, yourPartPesewas?: number | null }, shares: GuestOffers['shares']): string {
  if (o.differencePesewas > 0) {
    if (shares === 'everyone') return ` · each of you pays a part once they say yes${o.yourPartPesewas ? `; yours is ${ghCedis(o.yourPartPesewas)}` : ''}`
    return ' · you pay it once they say yes'
  }
  return o.differencePesewas < 0 && shares ? ' · back to each of you by your share' : ''
}

/**
 * What Resend's answer means for one email: `held` by the outbox; `repeat`
 * when its key was already used with other words (the brand or an owner
 * changed between two tries, #839), so this one didn't go; `failed` is worth
 * another try.
 */
export function emailOutcome(res: { data?: { id?: string } | null, error?: { name?: string } | null }): 'sent' | 'held' | 'not_configured' | 'repeat' | 'failed' {
  if (res.error?.name === 'missing_api_key') return 'not_configured'
  if (res.error?.name === 'invalid_idempotent_request') return 'repeat'
  if (res.error) return 'failed'
  return res.data?.id === 'outbox' ? 'held' : 'sent'
}
