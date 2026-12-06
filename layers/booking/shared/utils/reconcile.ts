/**
 * The daily check with Paystack (#312, TRD Payments step 6). Pure and
 * unit-tested (tests/unit/booking/reconcile.test.ts): `compareDay()` lines
 * up one day's Paystack transactions with our payment rows and says what
 * matches, what to settle and what needs a person.
 */
import { parseReference } from './payments'

export interface TheirTx { reference: string, amount: number, currency: string, status: string }
export interface OurPayment { reference: string, amountPesewas: number, currency: string, status: string, paidOnDay: boolean }

export interface Finding {
  kind: 'unknown_reference' | 'amount_mismatch' | 'missed_notice' | 'paid_here_not_there' | 'missing_at_paystack'
  reference: string
  ours: { amountPesewas: number, currency: string, status: string } | null
  theirs: { amountPesewas: number, currency: string, status: string } | null
  note: string
}

/**
 * - Not a booking reference (a console `TEST-…`): counted as other.
 * - Paid at Paystack, no payment row here: `unknown_reference`.
 * - Paid at Paystack and here, same amount and currency: matched.
 * - Paid at Paystack, different amount or currency, or ours marked
 *   mismatch: `amount_mismatch`.
 * - Paid at Paystack, still open or failed here: `missed_notice`, and it is
 *   to be settled (the server verifies again and applies it).
 * - Paid here, not successful at Paystack: `paid_here_not_there`.
 * - Paid here that day, not in Paystack's list at all: `missing_at_paystack`.
 */
export function compareDay(theirs: TheirTx[], ours: OurPayment[]) {
  const byRef = new Map(ours.map(p => [p.reference, p]))
  const seen = new Set<string>()
  const findings: Finding[] = []
  const toSettle: string[] = []
  let matched = 0
  let other = 0
  const o = (p?: OurPayment) => p ? { amountPesewas: p.amountPesewas, currency: p.currency, status: p.status } : null
  const t = (x: TheirTx) => ({ amountPesewas: x.amount, currency: x.currency, status: x.status })
  for (const x of theirs) {
    if (!parseReference(x.reference)) {
      other++
      continue
    }
    seen.add(x.reference)
    const p = byRef.get(x.reference)
    if (x.status !== 'success') {
      if (p?.status === 'success') findings.push({ kind: 'paid_here_not_there', reference: x.reference, ours: o(p), theirs: t(x), note: `Paid here, but Paystack says ${x.status}` })
      continue
    }
    if (!p) {
      findings.push({ kind: 'unknown_reference', reference: x.reference, ours: null, theirs: t(x), note: 'Paid at Paystack with a booking reference we have no payment for' })
      continue
    }
    if (p.amountPesewas !== x.amount || p.currency !== x.currency || p.status === 'mismatch') {
      findings.push({ kind: 'amount_mismatch', reference: x.reference, ours: o(p), theirs: t(x), note: 'Paystack and the booking disagree on the amount or currency' })
      continue
    }
    if (p.status === 'success') {
      matched++
      continue
    }
    findings.push({ kind: 'missed_notice', reference: x.reference, ours: o(p), theirs: t(x), note: `Paid at Paystack but ${p.status} here: the notice never arrived` })
    toSettle.push(x.reference)
  }
  for (const p of ours) {
    if (p.status === 'success' && p.paidOnDay && !seen.has(p.reference)) {
      findings.push({ kind: 'missing_at_paystack', reference: p.reference, ours: o(p), theirs: null, note: 'Paid here that day, but not in Paystack\'s list' })
    }
  }
  return { matched, other, findings, toSettle }
}
