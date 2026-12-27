/**
 * The guest's booking screens (#311): the words for each status, the terms
 * in one line, the contact check, the hold countdown and the phone's own
 * booking key. Pure and unit-tested; every amount and status comes from the
 * server (D39, D69, D72). docs/code/34-bookings.md, "Guest screens".
 */
import { isEmail, normalisePhone } from '../../../themes/shared/utils/contact'
import { answerWindowWords, PARTNER_ANSWER_DEFAULTS } from './partnerAnswerRules'
import { formatDate } from '../../../catalogue/shared/utils/intlFormat'

export type Tone = 'good' | 'wait' | 'warn' | 'done'
export interface StatusWords { headline: string, line: string, tone: Tone }

/**
 * Once the trip is over. After a quiet occasion (`isQuiet()`: the funeral
 * weekend) nobody is asked whether they loved it, thanked for coming or shown
 * the next one (#903), as nobody is asked How was it? (#885, D372).
 */
export const AFTER = {
  lively: { title: 'Hope you loved it', line: 'Thank you for coming. Plan the next one whenever you like.', live: 'That\'s the day. Thank you for coming.' },
  quiet: { title: 'Your trip has ended', line: 'What was booked and paid stays on this page, if you need it.', live: 'What was booked and paid stays on this page, if you need it.' }
} as const

/** What the booking page says for each status; `paidAny` once any payment went through */
export function statusWords(status: string, o: { paidAny?: boolean, balancePesewas?: number | null, /** A quiet occasion, a funeral (`isQuiet()`, #903) */ quiet?: boolean } = {}): StatusWords {
  switch (status) {
    case 'requested': return { headline: 'Request sent', line: 'Your host is pricing the parts that need it, and comes back to you with the price. Nothing is paid yet.', tone: 'wait' }
    case 'quoted': return { headline: 'Your price is ready', line: 'Your host has priced your trip. Pay to book it before the price runs out.', tone: 'wait' }
    case 'awaiting_payment': return { headline: 'Your places are held', line: 'Pay to keep them. After the time runs out they go back on sale.', tone: 'wait' }
    case 'awaiting_partner': return { headline: 'Paid. The partner is confirming', line: 'If they can\'t take you, you get every pesewa back.', tone: 'wait' }
    case 'confirmed': return { headline: 'You\'re booked', line: o.balancePesewas ? 'Your places are yours. Pay the rest by the date below.' : 'Your places are yours.', tone: 'good' }
    case 'balance_due': return { headline: 'Time to pay the rest', line: 'Pay the balance by the date below to keep your booking.', tone: 'warn' }
    case 'paid': return { headline: 'You\'re booked and paid', line: 'Everything is paid. See you at Senchi.', tone: 'good' }
    case 'completed': return { headline: AFTER[o.quiet ? 'quiet' : 'lively'].title, line: o.quiet ? AFTER.quiet.line : 'Thank you for coming.', tone: 'done' }
    case 'cancelled': return { headline: 'Cancelled', line: o.paidAny ? 'Any refund due goes back the way you paid.' : 'Nothing was paid.', tone: 'done' }
    case 'refunded': return { headline: 'Refunded', line: 'Your money has gone back the way you paid.', tone: 'done' }
    case 'expired': return { headline: 'Your places were let go', line: o.paidAny ? 'Your payment came too late for the places, so it goes back the way you paid.' : 'The time to pay ran out, and nothing was paid.', tone: 'done' }
    default: return { headline: 'Your booking', line: '', tone: 'wait' }
  }
}

/** Statuses the guest can pay from (POST /api/bookings/:code/pay, D72; a quote until it runs out, #39) */
export const PAYABLE = new Set(['quoted', 'awaiting_payment', 'confirmed', 'balance_due'])

/** Paying now starts the booking (a deposit, or all of it), rather than paying what's left */
export const FIRST_PAYMENT = new Set(['quoted', 'awaiting_payment'])

/**
 * What the booking page's Pay asks for: what the server's checkout will
 * charge. On a split booking, the booker's own share due now, worked out on
 * the server (`splitDuePesewas`, #600); otherwise, before the first payment,
 * what's left of the deposit (a gift card may have paid part, #62), and after
 * it, what's left of the total (`leftPesewas`, #918; a view the phone kept
 * from before has none, so it is worked out as it was).
 */
export function guestPayAmount(v: { status: string, totalPesewas: number | null, depositPesewas: number | null, netPesewas: number | null, leftPesewas?: number | null, firstPaymentPesewas?: number | null, splitDuePesewas?: number | null, cancelCharge?: { leftPesewas: number } | null }): number | null {
  // Cancelled on credit (#632, D287): what's left of the charge
  if (v.cancelCharge) return v.cancelCharge.leftPesewas
  if (v.splitDuePesewas != null) return v.splitDuePesewas
  if (v.firstPaymentPesewas != null) return v.firstPaymentPesewas
  if (FIRST_PAYMENT.has(v.status)) return Math.max(0, (v.depositPesewas ?? v.totalPesewas ?? 0) - (v.netPesewas ?? 0))
  if (v.leftPesewas !== undefined) return v.leftPesewas
  return v.totalPesewas == null ? null : Math.max(v.totalPesewas - (v.netPesewas ?? 0), 0)
}

/**
 * "Checking your payment…" (#624): the page waits, and hides Pay, while an attempt of the viewer's is open at Paystack.
 * Only the booker's own attempts count, so on a split booking another payer's open checkout doesn't hide the organiser's Pay.
 * A view without the mark (an older one the phone kept) counts every attempt, as before.
 */
export function checkingPayment(v: { status: string, payments: Array<{ status: string, byBooker?: boolean }> }): boolean {
  return FIRST_PAYMENT.has(v.status) && v.payments.some(p => p.status === 'initialized' && p.byBooker !== false)
}

/** Statuses the page keeps checking: money or a partner may still move it */
export const WATCHED = new Set(['awaiting_payment', 'awaiting_partner'])

/** The contact check before submitting: a name and a phone or an email that the server will take */
export function contactProblem(c: { name: string, phone: string, email: string }): string | null {
  if (!c.name.trim()) return 'Tell me your name.'
  const phone = c.phone.trim()
  const email = c.email.trim()
  if (!phone && !email) return 'Give a phone number or an email, so I can send your booking.'
  if (phone && !normalisePhone(phone)) return 'That phone number doesn\'t look right. Try 024 123 4567 or +44 7700 900123.'
  if (email && !isEmail(email)) return 'That email doesn\'t look right.'
  return null
}

/** Minutes and seconds left on a hold, "12:40"; null once it has run out */
export function holdLeft(expiresAt: string | null | undefined, now: number): string | null {
  if (!expiresAt) return null
  const ms = Date.parse(expiresAt) - now
  if (!(ms > 0)) return null
  const s = Math.ceil(ms / 1000)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/**
 * The phone's booking key (TRD Idempotency): one per submission, kept with
 * what was submitted, so a retry, a second tap or a reload after no signal
 * sends the same key and gets the same booking. A different trip or
 * contact gets a new key, and so does one whose booking has ended
 * (`keyAfterEnded()`).
 */
export function keyFor(saved: { sig: string, key: string } | null, sig: string, make: () => string): { sig: string, key: string } {
  return saved && saved.sig === sig && /^[0-9a-f-]{36}$/i.test(saved.key) ? saved : { sig, key: make() }
}

/** A booking that has ended: its places are gone, so it is no answer to someone booking now. Only a late payment brings an expired one back, and the Book sheet asks first */
export const BOOKING_ENDED: ReadonlySet<string> = new Set(['expired', 'cancelled', 'refunded'])

/**
 * The key to send instead, when the kept one's booking turns out to have
 * ended (#958, D396). One another tab of this phone kept for the same trip
 * meanwhile is used, so two tabs still make one booking; else a new one.
 */
export function keyAfterEnded(ended: { sig: string, key: string }, saved: { sig: string, key: string } | null, make: () => string): { sig: string, key: string } {
  return keyFor(saved?.key === ended.key ? null : saved, ended.sig, make)
}

/** A stable text of what is being submitted, for keyFor(). Wishes aren't part of it (#865): a cot more or less is the same booking */
export function submissionSig(body: Record<string, unknown>): string {
  const sort = (v: unknown): unknown => Array.isArray(v) ? v.map(sort) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v as object).sort().map(k => [k, sort((v as Record<string, unknown>)[k])])) : v
  const { wishes: _w, ...trip } = body
  return JSON.stringify(sort(trip))
}

/** The countdown on the trip hub's pass: "In 12 days", "Tomorrow", "Today"; null once the day has passed */
export function countdownWords(tripDate: string, today: string): string | null {
  const n = Math.round((Date.parse(`${tripDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000)
  if (n < 0) return null
  return n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : `In ${n} days`
}

/**
 * "Sat 26 Dec, 14:30": when a partner must answer (#658), in Accra time
 * (GMT). The day through formatDate's own path and the time by hand, so a
 * guest page never loads Intl's time formatting and the server and the phone
 * say the same (#243).
 */
export function dueWords(iso: string): string {
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${formatDate(d, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })}, ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`
}

/**
 * When the partners asked must answer (#658, #677): "By Sat 26 Dec, 14:30",
 * or each stop with its own time when they differ, since a no or no answer to
 * any one of them ends the booking. Null while nobody's time is known.
 */
export function partnerByWords(lines: Array<{ label: string, partnerDueAt: string }>): string | null {
  const asks = [...lines].sort((a, b) => a.partnerDueAt.localeCompare(b.partnerDueAt)).map(l => ({ label: l.label, by: dueWords(l.partnerDueAt) }))
  if (!asks.length) return null
  return new Set(asks.map(a => a.by)).size === 1 ? `By ${asks[0]!.by}` : asks.map(a => `${a.label} by ${a.by}`).join('; ')
}

export interface NextUp { title: string, line: string | null, action: 'pay' | 'directions' | 'plan-again' | 'plan-another' | null }

/**
 * The trip hub's Next up card (#114): the one thing to do now, as the trip
 * goes on. Amounts and dates arrive already in words; everything comes from
 * the booking the server sent (and its trip card's meeting point).
 */
export function nextUp(o: {
  status: string
  today: string
  tripDate: string
  checking?: boolean
  /** "12:40" while places are held */
  holdLeft?: string | null
  /** What Pay asks for now, in words */
  payNow?: string | null
  /** What's left to pay, in words, and of what total; null or empty when nothing is left */
  left?: string | null
  total?: string | null
  /** In words: the balance's or the quote's last day */
  dueWords?: string | null
  meet?: { time: string, place: string | null, pickup: boolean } | null
  paidAny?: boolean
  /** A split booking whose booker owes nothing now while others still do (#600): no Pay, and no "Pay GH₵0" */
  splitPaid?: boolean
  /** In words: when the last partner asked must answer, from the stops' stored deadlines (#658) */
  partnerBy?: string | null
  /** The usual window in words, when no deadline is known yet */
  partnerWindow?: string
  /** Cancelled on credit (#632, D287): the charge and what's left of it, in words; `left` null once it's paid */
  charge?: { total: string, left: string | null } | null
  /** A quiet occasion, a funeral (`isQuiet()`): no wishes for a wonderful time, no next trip (#903) */
  quiet?: boolean
}): NextUp {
  if (o.checking) return { title: 'Checking your payment…', line: 'Paystack is telling me. This page updates by itself.', action: null }
  if (o.splitPaid) {
    // At a split's deadline the places (or the quote) go and everyone who paid gets it back (D178, D221)
    if (o.status === 'awaiting_payment' && o.holdLeft) return { title: 'You\'ve paid your part', line: `The others have ${o.holdLeft} to pay theirs. If they don't, the places go and you get yours back.`, action: null }
    if (o.status === 'quoted') return { title: 'You\'ve paid your part', line: `The others pay theirs${o.dueWords ? ` by ${o.dueWords}` : ''}. If they don't, the quote ends and you get yours back.`, action: null }
  }
  if (o.charge) {
    return o.charge.left
      ? { title: `Pay the cancellation charge${o.dueWords ? ` by ${o.dueWords}` : ''}`, line: `The booking terms keep ${o.charge.total}; ${o.charge.left} is left to pay.`, action: 'pay' }
      : { title: 'Cancelled', line: `The cancellation charge, ${o.charge.total}, is paid. Nothing more is due.`, action: 'plan-again' }
  }
  const ended = statusWords(o.status, { paidAny: o.paidAny })
  switch (o.status) {
    case 'awaiting_payment':
      return o.holdLeft
        ? { title: `Pay ${o.payNow} to keep your places`, line: `They're held for ${o.holdLeft}, then go back on sale.`, action: 'pay' }
        : { title: 'Your places were let go', line: 'The time to pay ran out, and nothing was paid.', action: 'plan-again' }
    case 'quoted':
      return { title: `Pay ${o.payNow}${o.dueWords ? ` by ${o.dueWords}` : ''} to book it`, line: 'Your host has priced your trip.', action: 'pay' }
    case 'requested':
      return { title: 'Your host is pricing it', line: 'The price will show here, with a button to pay. Nothing is paid until you agree.', action: null }
    case 'awaiting_partner':
      return { title: 'The partner is confirming', line: `${o.partnerBy ? o.partnerBy : `Usually ${o.partnerWindow ?? answerWindowWords(PARTNER_ANSWER_DEFAULTS)}`}. If they can't take you, you get every pesewa back.`, action: null }
    case 'cancelled':
    case 'refunded':
    case 'expired':
      return { title: ended.headline, line: ended.line, action: 'plan-again' }
  }
  const days = Math.round((Date.parse(`${o.tripDate}T00:00:00Z`) - Date.parse(`${o.today}T00:00:00Z`)) / 86_400_000)
  if (o.status === 'completed' || days < 0) return o.quiet ? { title: AFTER.quiet.title, line: AFTER.quiet.line, action: null } : { title: AFTER.lively.title, line: AFTER.lively.line, action: 'plan-another' }
  if (o.splitPaid && days > 0 && (o.status === 'confirmed' || o.status === 'balance_due')) {
    return { title: 'You\'ve paid your part', line: `You're booked. The others pay the rest of theirs${o.dueWords ? ` by ${o.dueWords}` : ''}.`, action: null }
  }
  if (o.left && (o.status === 'confirmed' || o.status === 'balance_due')) {
    return { title: `Pay the rest${o.dueWords ? ` by ${o.dueWords}` : ''}`, line: `${o.left} left${o.total ? ` of ${o.total}` : ''}.`, action: 'pay' }
  }
  const where = o.meet ? (o.meet.pickup ? `Pick-up at ${o.meet.time}` : `Meet ${o.meet.time}${o.meet.place ? ` at ${o.meet.place}` : ''}`) : null
  if (days === 0) return { title: where ? `Today: ${where.charAt(0).toLowerCase()}${where.slice(1)}` : 'Today\'s the day', line: o.quiet ? 'Everything is arranged.' : 'Have a wonderful time.', action: o.meet?.place ? 'directions' : null }
  return { title: where ?? 'You\'re all set', line: o.meet?.pickup ? 'Your driver collects you in Accra.' : 'Everything is paid.', action: o.meet?.place ? 'directions' : null }
}
