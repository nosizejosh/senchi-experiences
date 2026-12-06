/**
 * The guest's booking screens (#311): the words for each status, the terms
 * in one line, the contact check, the hold countdown and the phone's own
 * booking key. Pure and unit-tested; every amount and status comes from the
 * server (D39, D69, D72). docs/code/34-bookings.md, "Guest screens".
 */
import { isEmail, normalisePhone } from '../../../themes/shared/utils/contact'

export type Tone = 'good' | 'wait' | 'warn' | 'done'
export interface StatusWords { headline: string, line: string, tone: Tone }

/** What the booking page says for each status; `paidAny` once any payment went through */
export function statusWords(status: string, o: { paidAny?: boolean, balancePesewas?: number | null } = {}): StatusWords {
  switch (status) {
    case 'requested': return { headline: 'Request sent', line: 'Your host is pricing the parts that need it, and comes back to you with the price. Nothing is paid yet.', tone: 'wait' }
    case 'quoted': return { headline: 'Your price is ready', line: 'Your host has priced your trip. Pay to book it before the price runs out.', tone: 'wait' }
    case 'awaiting_payment': return { headline: 'Your places are held', line: 'Pay to keep them. After the time runs out they go back on sale.', tone: 'wait' }
    case 'awaiting_partner': return { headline: 'Paid. The partner is confirming', line: 'If they can\'t take you, you get every pesewa back.', tone: 'wait' }
    case 'confirmed': return { headline: 'You\'re booked', line: o.balancePesewas ? 'Your places are yours. Pay the rest by the date below.' : 'Your places are yours.', tone: 'good' }
    case 'balance_due': return { headline: 'Time to pay the rest', line: 'Pay the balance by the date below to keep your booking.', tone: 'warn' }
    case 'paid': return { headline: 'You\'re booked and paid', line: 'Everything is paid. See you by the Volta.', tone: 'good' }
    case 'completed': return { headline: 'Hope you loved it', line: 'Thank you for coming.', tone: 'done' }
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
 * contact gets a new key.
 */
export function keyFor(saved: { sig: string, key: string } | null, sig: string, make: () => string): { sig: string, key: string } {
  return saved && saved.sig === sig && /^[0-9a-f-]{36}$/i.test(saved.key) ? saved : { sig, key: make() }
}

/** A stable text of what is being submitted, for keyFor() */
export function submissionSig(body: Record<string, unknown>): string {
  const sort = (v: unknown): unknown => Array.isArray(v) ? v.map(sort) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v as object).sort().map(k => [k, sort((v as Record<string, unknown>)[k])])) : v
  return JSON.stringify(sort(body))
}
