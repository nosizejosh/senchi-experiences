/**
 * Credit terms (#583, D254). Pure: the server, the back office and the tests
 * share these rules. Amounts are integer pesewas; days are ISO dates.
 */
import type { Problem } from './corporate'
import { cedis } from './receipt'
import { amountRange, COMPANY_DEFAULTS, type CompanyRules } from './companyRules'

/** The most one recorded bank transfer or payback can be: the database's own check on bank_transfer (#687, D289) */
export const BANK_ENTRY_MAX_PESEWAS = 100_000_000

/** A bank's reference as it is written on a statement: letters, digits, spaces and / - . _ # */
export const BANK_REF_RE = /^[A-Za-z0-9 /._#-]{3,40}$/

export interface CreditTerms { days: number, limitPesewas: number }

/** What's wrong with credit terms, in words; empty when they can be saved. The bounds are System → Bookings' (#663, D273) */
export function creditProblems(t: CreditTerms, b: Pick<CompanyRules, 'creditDaysMax' | 'creditLimitMinPesewas' | 'creditLimitMaxPesewas'> = COMPANY_DEFAULTS): Problem[] {
  const out: Problem[] = []
  if (!Number.isInteger(t.days) || t.days < 1 || t.days > b.creditDaysMax) out.push({ field: 'days', message: `Net days from 1 to ${b.creditDaysMax} after the trip` })
  if (!Number.isInteger(t.limitPesewas) || t.limitPesewas < b.creditLimitMinPesewas || t.limitPesewas > b.creditLimitMaxPesewas) out.push({ field: 'limitPesewas', message: `A credit limit from ${amountRange(b.creditLimitMinPesewas, b.creditLimitMaxPesewas)}` })
  return out
}

const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)

/** The day what's left on a booking on credit is due: the trip's last day (its date plus its nights) plus the company's net days */
export function creditDueOn(onDate: string, nights: number | null, days: number): string {
  return addDays(addDays(onDate, Math.max(0, nights ?? 0)), days)
}

/** What a company can still put on credit: its limit less what its bookings on credit still owe, never below nothing */
export const creditLeft = (limitPesewas: number, owedPesewas: number) => Math.max(0, limitPesewas - Math.max(0, owedPesewas))

export interface CreditAsk {
  status: string
  totalPesewas: number | null
  split: boolean
  paidPesewas: number
  onCredit: boolean
  invoiceInForce: boolean
  /** What the invoice in force bills: it must be the booking's total */
  invoicePesewas?: number | null
  terms: CreditTerms | null
  companyActive: boolean
  /** What the company's other bookings on credit still owe */
  owedPesewas: number
  /** One of the company's bookings on credit is past its day with money left */
  overdue: boolean
  /** The quote's last day or the hold's end has passed */
  lapsed: boolean
}

/**
 * Why a booking can't be confirmed on credit, in words, or null when it can
 * (D254): a whole booking for a company with terms, a quote or awaiting
 * payment, nothing paid, not split, still open, with an invoice in force,
 * within the company's credit left, and the company not overdue.
 */
export function creditRefusal(a: CreditAsk): string | null {
  if (a.onCredit) return 'This booking is on credit already.'
  if (!a.terms) return 'This company has no credit terms. A sys-admin sets them on the company\'s page.'
  if (!a.companyActive) return 'This company is marked inactive.'
  if (a.overdue) return 'This company has a booking on credit that is overdue. No more credit until it is paid.'
  if (a.status !== 'quoted' && a.status !== 'awaiting_payment') return a.status === 'requested' ? 'Quote it first.' : `This booking is ${a.status.replace(/_/g, ' ')}; only a quote or a booking waiting for payment goes on credit.`
  if (a.lapsed) return 'Its time to pay has run out. Quote it again.'
  if (a.split) return 'The group split this booking, so each pays their own share: it can\'t go on credit.'
  if (a.paidPesewas > 0) return 'Someone has paid towards it already, so it is paid the usual way.'
  if (!a.totalPesewas) return 'It has no price yet.'
  if (!a.invoiceInForce) return 'Issue the invoice first: the company pays against it.'
  if (a.invoicePesewas != null && a.invoicePesewas !== a.totalPesewas) return `The invoice in force says ${cedis(a.invoicePesewas)}, not the booking's ${cedis(a.totalPesewas)}: issue it again first.`
  const left = creditLeft(a.terms.limitPesewas, a.owedPesewas)
  if (a.totalPesewas > left) return `It is more than the company's credit left (${cedis(left)} of ${cedis(a.terms.limitPesewas)}).`
  return null
}

const ENDED = ['cancelled', 'refunded', 'expired']

/** What a booking on credit is owed in all: its total, or once it has ended the cancellation charge the app invoiced (#632, D287), else nothing */
export const owedInAll = (b: { status: string, totalPesewas: number | null, cancelChargePesewas: number | null }) => ENDED.includes(b.status) ? b.cancelChargePesewas ?? 0 : b.totalPesewas ?? 0

export interface CreditCancelMoney {
  /** What the terms keep, never more than the booking's total */
  chargePesewas: number
  /** Sent back through Paystack now, over its payments */
  refundPesewas: number
  /** Bank transfers above the charge: a person pays these back from the account */
  backPesewas: number
  /** Still owed on the charge */
  leftPesewas: number
}

/**
 * The money of cancelling a booking on credit (#632, D287). The company owes
 * the charge its terms keep. Transfers cover it first, so that what goes back
 * goes by Paystack wherever it can (the app sends that itself); only
 * transfers above the whole charge are left for a person to pay back.
 */
export function creditCancelMoney(o: { termsKeepPesewas: number, paystackPesewas: number, transfersPesewas: number }): CreditCancelMoney {
  const chargePesewas = Math.max(0, o.termsKeepPesewas)
  const paystack = Math.max(0, o.paystackPesewas)
  const transfers = Math.max(0, o.transfersPesewas)
  const short = Math.max(0, chargePesewas - transfers)
  return { chargePesewas, refundPesewas: Math.max(0, paystack - short), backPesewas: Math.max(0, transfers - chargePesewas), leftPesewas: Math.max(0, short - paystack) }
}

/**
 * What Finance does itself when a cancellation is settled by hand (D254):
 * Paystack's own refund is worked out without the transfers, so everything
 * in above the charge is paid back by bank, or what is short is invoiced.
 */
export function byHandMoney(o: { termsKeepPesewas: number, paystackPesewas: number, transfersPesewas: number, refundPesewas: number }): CreditCancelMoney {
  const chargePesewas = Math.max(0, o.termsKeepPesewas)
  const held = Math.max(0, o.paystackPesewas - o.refundPesewas) + Math.max(0, o.transfersPesewas)
  return { chargePesewas, refundPesewas: o.refundPesewas, backPesewas: Math.max(0, held - chargePesewas), leftPesewas: Math.max(0, chargePesewas - held) }
}

/**
 * Bank transfers a cancelled booking still has to pay back (#632, D287):
 * what is in above its charge, up to what came by bank. Paystack's part goes
 * back by itself; one it refused counts here until it has gone.
 */
export const transfersToPayBack = (o: { chargePesewas: number | null, paystackPesewas: number, transfersPesewas: number }) =>
  o.chargePesewas == null ? 0 : Math.max(0, Math.min(o.transfersPesewas, o.paystackPesewas + o.transfersPesewas - o.chargePesewas))

/** The day a cancellation charge is due: the booking's own net days (its due day less the trip's last day) after the day it was cancelled */
export function chargeDueOn(b: { onDate: string, nights: number | null, creditDueOn: string }, cancelledOn: string): string {
  const net = Math.round((Date.parse(`${b.creditDueOn}T00:00:00Z`) - Date.parse(`${creditDueOn(b.onDate, b.nights, 0)}T00:00:00Z`)) / 86_400_000)
  return addDays(cancelledOn, Math.max(1, net))
}

/**
 * A booking on credit that ended and Finance settles outside the app (D287's
 * "by hand"): no charge was kept, so the app never says what is owed either
 * way. What Finance did by bank is still recorded, so the monthly totals are
 * right (#801, D369).
 */
export const byHandEnded = (b: { onCredit: boolean, status: string, chargePesewas: number | null | undefined }) => b.onCredit && ENDED.includes(b.status) && b.chargePesewas == null

/**
 * The most that can be recorded on one (#801, D369): in, up to what the trip
 * cost and hasn't had, since a charge is never more; back, up to what the
 * company has in by bank.
 */
export const byHandRoom = (o: { totalPesewas: number | null, paystackPesewas: number, transfersPesewas: number }) => ({
  inPesewas: Math.max(0, (o.totalPesewas ?? 0) - o.paystackPesewas - o.transfersPesewas),
  backPesewas: Math.max(0, o.transfersPesewas)
})

/** Why money paid back can't be recorded, in words, or null (#632, D287): after a cancellation the app settled, up to the transfers above its charge; after one Finance settles by hand, up to what the company has in by bank (`byHand`, #801, D369) */
export function paybackRefusal(t: { amountPesewas: number, sentOn: string, reference: string }, b: { settled: boolean, backPesewas: number, byHand?: boolean }, today: string): string | null {
  if ((!b.settled && !b.byHand) || b.backPesewas <= 0) return 'There is no bank transfer to pay back on this booking.'
  if (!Number.isInteger(t.amountPesewas) || t.amountPesewas <= 0) return 'Give the amount in cedis, like 2500 or 2500.50.'
  if (t.amountPesewas > b.backPesewas) return b.byHand ? `That is more than the company has in by bank (${cedis(b.backPesewas)}).` : `That is more than is to be paid back (${cedis(b.backPesewas)}).`
  if (t.amountPesewas > BANK_ENTRY_MAX_PESEWAS) return `One entry is at most ${cedis(BANK_ENTRY_MAX_PESEWAS)}; record a larger one in parts, with the same reference.`
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t.sentOn) || Number.isNaN(Date.parse(`${t.sentOn}T00:00:00Z`))) return 'Give the day it left the account.'
  if (t.sentOn > today) return 'The day it left the account can\'t be in the future.'
  if (!BANK_REF_RE.test(t.reference.trim())) return 'The bank\'s reference: 3 to 40 letters, digits, spaces and / . _ # -'
  return null
}

/** Why a bank transfer can't be recorded, in words, or null (D254): on a booking on credit, a whole-pesewa amount up to what's left, a day not in the future, a reference. After a cancellation the app settled, up to what the trip had left (`roomPesewas`): money can reach the bank before the cancellation and be seen after it, and what is above the charge is then paid back (#632). The same room after one Finance settles by hand: a charge the company paid by bank (`byHand`, #801, D369) */
export function transferRefusal(t: { amountPesewas: number, receivedOn: string, reference: string }, b: { onCredit: boolean, status: string, leftPesewas: number, chargePesewas?: number | null, roomPesewas?: number, byHand?: boolean }, today: string): string | null {
  if (!b.onCredit) return 'Bank transfers are recorded only on a booking on credit.'
  if (ENDED.includes(b.status) && b.chargePesewas == null && !b.byHand) return `This booking is ${b.status}; nothing more is due on it.`
  if (!Number.isInteger(t.amountPesewas) || t.amountPesewas <= 0) return 'Give the amount in cedis, like 2500 or 2500.50.'
  if (ENDED.includes(b.status)) {
    if (t.amountPesewas > (b.roomPesewas ?? 0)) return `That is more than the trip had left to pay (${cedis(b.roomPesewas ?? 0)}).`
  }
  else if (t.amountPesewas > b.leftPesewas) return `That is more than is left to pay (${cedis(b.leftPesewas)}).`
  if (t.amountPesewas > BANK_ENTRY_MAX_PESEWAS) return `One entry is at most ${cedis(BANK_ENTRY_MAX_PESEWAS)}; record a larger one in parts, with the same reference.`
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t.receivedOn) || Number.isNaN(Date.parse(`${t.receivedOn}T00:00:00Z`))) return 'Give the day it reached the account.'
  if (t.receivedOn > today) return 'The day it reached the account can\'t be in the future.'
  if (!BANK_REF_RE.test(t.reference.trim())) return 'The bank\'s reference: 3 to 40 letters, digits, spaces and / . _ # -'
  return null
}
