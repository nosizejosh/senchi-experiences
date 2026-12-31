/**
 * What 82Brands pays a host for its own stays and experiences (#730, D328):
 * the sums, kept pure so the tests can run them. Integer pesewas. Nothing here
 * moves money.
 *
 * A host is paid its own price for each stop, less the taxes in it (82Brands
 * is the seller, so it pays them) and less the host's own offer. An offer
 * code, a referral or an affiliate comes out of 82Brands' margin and never
 * out of the host's price (D100), as with a partner's rate. What 82Brands
 * charges the host (#731, D329) comes off last: a commission on each stop, or a
 * subscription off the whole payout.
 */
import { splitInclusive, taxesFor, taxWithDefaults } from '../../../catalogue/shared/utils/tax'
import type { HostChargeRules } from './hostPayRules'
import { refundPercent, type RefundTier } from '../../../catalogue/shared/utils/cancellation'

export interface HostPayLine {
  id: string
  /** The host's own, not a partner's: only these are ever paid here */
  own: boolean
  /** The product's kind, for its taxes */
  kind: string | null
  /** A stay's nights: what a founding guest's offer comes off (D315) */
  night: boolean
  amountPesewas: number
  /** Ordered in the flat (#66): paid at its own price, so no code ever took anything off it */
  inStay: boolean
  /** Its own cancellation terms, else the booking's */
  terms: RefundTier[] | null
  /** Swapped out for the weather (#590): what the guest paid of it that wasn't given back; null when it wasn't swapped */
  swapKeptPesewas: number | null
}

export interface HostPayBooking {
  /** delivered | late_cancel */
  kind: 'delivered' | 'late_cancel'
  discountPesewas: number
  /** The whole booking's total, in-stay orders included: what a paid booking holds unless money went back */
  totalPesewas: number
  /** The trip's total after any code, without in-stay orders: what cancelling shares a code's money off by */
  tripTotalPesewas: number
  /** The code was a founding guest's invitation: the host's own offer on its own rooms (D315) */
  founding: boolean
  /** The tax settings the booking was made under (D215); null carries none */
  taxTerms: unknown
  /** The booking's own cancellation scale, as cancelling used it */
  policy: RefundTier[]
  /** For a late cancellation: whole days from the day it was cancelled to the trip's first day */
  daysBefore: number
  /** What is still in: payments and bank transfers less everything refunded or on its way back */
  heldPesewas: number
  /** 82Brands' share of each stop, as set when the booking was made (#731); nothing when missing */
  commissionPercent?: number
  /** The lines that count: standing ones, or for a cancellation the ones that had been committed to */
  lines: HostPayLine[]
}

export interface HostStopPay {
  lineId: string
  /** The host's price for it: the guest's price less the host's own offer, and for a cancellation only the part kept */
  grossPesewas: number
  /** The taxes in that price, which 82Brands pays */
  taxesPesewas: number
  /** The share of the stop kept (100 when it happened) */
  keepsPercent: number
  /** 82Brands' commission on the price before taxes (#731) */
  chargePesewas: number
  /** What the host is due: the price less the taxes and the commission */
  amountPesewas: number
}

/** The host's own offer shared over its rooms by price, the last taking the remainder; nothing for any other code */
function hostsOffer(b: HostPayBooking): Map<string, number> {
  const out = new Map<string, number>()
  if (!b.founding || b.discountPesewas <= 0) return out
  const rooms = b.lines.filter(l => l.own && l.night && !l.inStay && l.amountPesewas > 0)
  const sum = rooms.reduce((n, l) => n + l.amountPesewas, 0)
  const off = Math.min(b.discountPesewas, sum)
  let left = off
  rooms.forEach((l, i) => {
    const share = i === rooms.length - 1 ? left : Math.floor(off * l.amountPesewas / sum)
    left -= share
    out.set(l.id, share)
  })
  return out
}

/** What the guest was charged for a line after any code, as cancelling counts it (`planCancel()`) */
function charged(l: HostPayLine, b: HostPayBooking): number {
  if (l.inStay || b.discountPesewas <= 0) return l.amountPesewas
  const full = b.tripTotalPesewas + b.discountPesewas
  return full > 0 ? Math.floor(l.amountPesewas * b.tripTotalPesewas / full) : 0
}

/** What the terms kept of a late cancellation, over every stop: anything held above it is still on its way back to the guest */
export function termsKept(b: HostPayBooking): number {
  return b.lines.reduce((n, l) => n + (l.swapKeptPesewas ?? Math.ceil(charged(l, b) * (100 - refundPercent(l.terms ?? b.policy, b.daysBefore)) / 100)), 0)
}

/**
 * What each of the host's own stops on a booking is owed. Delivered: its
 * price; when some of the guest's money went back since, that much less, in
 * proportion, so a goodwill refund is shared and a full one pays nothing.
 * Cancelled late by the guest: the share its terms kept, cut in
 * proportion when less is in than the terms keep (a deposit smaller than what
 * is kept: nothing more is ever asked of the guest, so there is nothing more
 * to pass on). A stop that keeps nothing is left out.
 */
export function hostStops(b: HostPayBooking): HostStopPay[] {
  const taxes = b.taxTerms ? taxWithDefaults(b.taxTerms) : null
  const offer = hostsOffer(b)
  const price = (l: HostPayLine) => Math.max(0, l.amountPesewas - (offer.get(l.id) ?? 0))
  const keeps = (l: HostPayLine) => b.kind === 'delivered' ? 100 : 100 - refundPercent(l.terms ?? b.policy, b.daysBefore)
  const keptAll = termsKept(b)
  const held = Math.max(0, b.heldPesewas)
  const out: HostStopPay[] = []
  for (const l of b.lines.filter(x => x.own)) {
    let keepsPercent = keeps(l)
    let gross: number
    if (l.swapKeptPesewas != null) {
      gross = Math.min(price(l), Math.max(0, l.swapKeptPesewas))
      keepsPercent = l.amountPesewas > 0 ? Math.round(gross * 100 / l.amountPesewas) : 0
    }
    else gross = Math.floor(price(l) * keepsPercent / 100)
    const due = b.kind === 'late_cancel' ? keptAll : b.totalPesewas
    if (held < due) gross = Math.floor(gross * held / due)
    if (gross <= 0) continue
    const split = splitInclusive(gross, taxes ? taxesFor(l.kind, taxes) : [])
    const chargePesewas = Math.round(split.netPesewas * Math.min(100, Math.max(0, b.commissionPercent ?? 0)) / 100)
    out.push({ lineId: l.id, grossPesewas: gross, taxesPesewas: gross - split.netPesewas, keepsPercent, chargePesewas, amountPesewas: split.netPesewas - chargePesewas })
  }
  return out
}

/**
 * The commission a booking carries: the percent set when it was made. How a
 * host is charged changes with the month, so it is none in a month that began
 * on a subscription, and a month that began on commission stays on it: never
 * both, never neither.
 */
export function commissionAt(at: (d: Date) => HostChargeRules, booked: Date): number {
  const start = new Date(Date.UTC(booked.getUTCFullYear(), booked.getUTCMonth(), 1))
  return at(start).chargeBy === 'commission' ? at(booked).commissionPercent : 0
}

/**
 * What a host owes for one whole month (its first day, YYYY-MM-DD) by
 * subscription, in pesewas: what was set as the month began, so one set during
 * it starts with the next. Nothing for a host that joined after it began.
 */
export function subscriptionFor(month: string, o: { hostSince: Date | null, at: (d: Date) => HostChargeRules }): number {
  const start = new Date(`${month}T00:00:00Z`)
  if (o.hostSince && o.hostSince > start) return 0
  const r = o.at(start)
  return r.chargeBy === 'subscription' ? Math.max(0, r.monthlyCedis) * 100 : 0
}

/** Months still owed taken off what a payout has left to send, the oldest first; the rest waits for the next payout */
export function takeCharges(leftPesewas: number, charges: { id: string, remaining: number }[]): { id: string, amountPesewas: number }[] {
  const out: { id: string, amountPesewas: number }[] = []
  let left = leftPesewas
  for (const c of charges) {
    const take = Math.min(left, c.remaining)
    if (take <= 0) continue
    out.push({ id: c.id, amountPesewas: take })
    left -= take
  }
  return out
}
