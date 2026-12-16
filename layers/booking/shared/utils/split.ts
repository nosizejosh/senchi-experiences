/**
 * Split payment (#101, D177, D178): each person in a group pays their own
 * share. Pure and unit-tested (tests/unit/booking/split.test.ts); the server
 * works out every share here and the browser never sets one.
 *
 * - A split booking is paid in full by its shares: equal (odd pesewas one
 *   each to the first payers, the organiser first), by what each
 *   person joins (the roster's choices, D176), or amounts the organiser types
 *   that add up to the total. Shares always add up to the booking's total, to
 *   the pesewa.
 * - Payer 1 is the organiser. A share left unpaid can be covered by the
 *   organiser (it moves to their share), and a payer who drops out before
 *   paying has their share spread over the others (equal and by choices) or
 *   given to the organiser (custom). Shares still add up to the total.
 * - The places stay held until a deadline: 24 hours after the split is set,
 *   or 12 hours before the trip's first day begins, whichever is sooner.
 */
import { partsByChoices, shareOut } from '../../../groups/shared/utils/groupRoster'

export type SplitMethod = 'equal' | 'choices' | 'custom'
export const SPLIT_METHODS: SplitMethod[] = ['equal', 'choices', 'custom']

/** The smallest share: Paystack takes charges from GH₵1 */
export const SPLIT_MIN_PESEWAS = 100
/** How long the group has to pay, and how close to the trip it must be done (D178) */
export const SPLIT_HOURS = 24
export const SPLIT_LEAD_HOURS = 12
/** Less time than this left and splitting isn't offered: pay in one go */
export const SPLIT_MIN_MINUTES = 60

const HOUR = 3_600_000

/** When the group must have paid: 24 hours from now, or 12 hours before the trip's first day (Ghana is GMT); null when under an hour is left */
export function splitDeadline(now: Date, onDate: string): Date | null {
  const tripStarts = Date.parse(`${onDate}T00:00:00Z`)
  const at = Math.min(now.getTime() + SPLIT_HOURS * HOUR, tripStarts - SPLIT_LEAD_HOURS * HOUR)
  return at - now.getTime() >= SPLIT_MIN_MINUTES * 60_000 ? new Date(at) : null
}

/** Scales amounts to add up to `total`, keeping their proportions, the remainders going to the largest fractions first (ties to the earliest) */
export function scaleTo(amounts: number[], total: number): number[] {
  const sum = amounts.reduce((n, x) => n + x, 0)
  if (sum === total) return [...amounts]
  if (sum <= 0) return shareOut(total, amounts.length)
  const raw = amounts.map(a => (a * total) / sum)
  const out = raw.map(Math.floor)
  let left = total - out.reduce((n, x) => n + x, 0)
  const order = raw.map((r, i) => ({ i, frac: r - Math.floor(r) })).sort((a, b) => b.frac - a.frac || a.i - b.i)
  for (const { i } of order) {
    if (left <= 0) break
    out[i]!++
    left--
  }
  return out
}

export type Shares = { shares: number[] } | { error: string }

const tooSmall = (shares: number[]): Shares => shares.some(s => s < SPLIT_MIN_PESEWAS)
  ? { error: `Every share has to be at least ${(SPLIT_MIN_PESEWAS / 100).toFixed(0)} cedi. Split it between fewer people.` }
  : { shares }

/** Equal shares for `n` payers; odd pesewas go one each to the first, the organiser first */
export function equalShares(total: number, n: number): Shares {
  if (n < 2) return { error: 'Choose at least one other person to split with.' }
  return tooSmall(shareOut(total, n))
}

/**
 * Shares by what each person joins: each person's part (`partsByChoices()`,
 * D176) goes to whoever pays for them; places nobody has named go to the
 * organiser (payer index 0). Scaled to the booking's total, which can differ
 * from the lines by an offer code. Every stop must be priced.
 */
export function choicesShares(
  total: number,
  lines: Array<{ product: string, amountPesewas: number | null }>,
  people: Array<{ id: string, skips: string[], payer: number }>,
  guests: number,
  stays: Set<string>,
  payers: number,
  /** The plan's stops, for a stop the planner kept for part of the group (D176) */
  stops: Array<{ product: string, guests?: number, planned?: number | null }> = []
): Shares {
  if (payers < 2) return { error: 'Choose at least one other person to split with.' }
  if (lines.some(l => l.amountPesewas == null)) return { error: 'Every stop needs its price before the group can split by what each joins.' }
  const { parts, unnamedPesewas } = partsByChoices(lines, people, guests, stays, stops)
  const byPayer = Array.from({ length: payers }, () => 0)
  for (const p of people) byPayer[p.payer]! += parts[p.id] ?? 0
  byPayer[0]! += unnamedPesewas
  return tooSmall(scaleTo(byPayer, total))
}

/** Amounts the organiser typed: whole pesewas, at least GH₵1 each, adding up to the total exactly */
export function customShares(total: number, amounts: number[]): Shares {
  if (amounts.length < 2) return { error: 'Choose at least one other person to split with.' }
  if (amounts.some(a => !Number.isInteger(a) || a < 0)) return { error: 'Give each share in cedis, like 250 or 250.50.' }
  const sum = amounts.reduce((n, x) => n + x, 0)
  if (sum !== total) return { error: `The shares come to ${(sum / 100).toFixed(2)} cedis; they have to come to ${(total / 100).toFixed(2)}.` }
  return tooSmall(amounts)
}

export type PayerStatus = 'due' | 'covered' | 'dropped'
export interface SplitPayer { id: string, number: number, status: PayerStatus | string, sharePesewas: number | null }
export interface SplitPayment { payerId: string, amountPesewas: number, status: string }

/** What a payer has paid: their successful charges */
export const paidBy = (payments: SplitPayment[], payerId: string) =>
  payments.filter(p => p.payerId === payerId && p.status === 'success').reduce((n, p) => n + p.amountPesewas, 0)

/**
 * What a payer's share counts as. Covering or dropping out fixes it at what
 * they had paid by then (`sharePesewas`, none when nothing), so money that
 * comes in from them afterwards (a checkout left open) is extra and goes back.
 */
export const effectiveShare = (p: SplitPayer, _payments?: SplitPayment[]) => p.sharePesewas ?? 0

/**
 * What the shares have brought in: each payer counts up to their share, so
 * someone who pays twice (two checkouts both went through) never stands in
 * for someone who hasn't paid. The extra goes back (`overpaidBy()`).
 */
export const paidTowardShares = (payers: SplitPayer[], payments: SplitPayment[]) =>
  payers.reduce((n, p) => n + Math.min(paidBy(payments, p.id), effectiveShare(p, payments)), 0)

/** How much a payer has paid beyond their share */
export const overpaidBy = (p: SplitPayer, payments: SplitPayment[]) => Math.max(0, paidBy(payments, p.id) - effectiveShare(p, payments))

/** What each payer still owes, and whether the group has paid in full */
export function splitProgress(payers: SplitPayer[], payments: SplitPayment[]) {
  const rows = payers.map(p => {
    const paid = paidBy(payments, p.id)
    return { id: p.id, number: p.number, status: p.status, sharePesewas: effectiveShare(p, payments), paidPesewas: paid, leftPesewas: Math.max(0, effectiveShare(p, payments) - paid) }
  })
  const paid = rows.reduce((n, r) => n + r.paidPesewas, 0)
  return { rows, paidPesewas: paid, leftPesewas: rows.reduce((n, r) => n + r.leftPesewas, 0) }
}

export interface PayerChange { id: string, sharePesewas?: number | null, status?: PayerStatus }

/**
 * The organiser covers what payer `number` hasn't paid: it moves to the
 * organiser's share, and the payer's share becomes what they paid. Only a
 * payer still due, not the organiser, with something left.
 */
export function coverShare(payers: SplitPayer[], payments: SplitPayment[], number: number): { changes: PayerChange[], movedPesewas: number } | { error: string } {
  const p = payers.find(x => x.number === number)
  const organiser = payers.find(x => x.number === 1)
  if (!p || !organiser || number === 1) return { error: 'That isn\'t someone else\'s share.' }
  if (p.status !== 'due') return { error: 'That share is settled already.' }
  const paid = paidBy(payments, p.id)
  const left = (p.sharePesewas ?? 0) - paid
  if (left <= 0) return { error: 'They\'ve paid their share.' }
  return {
    movedPesewas: left,
    changes: [
      { id: organiser.id, sharePesewas: (organiser.sharePesewas ?? 0) + left },
      // Their share is now what they paid; none when nothing (effectiveShare)
      { id: p.id, status: 'covered', sharePesewas: paid > 0 ? paid : null }
    ]
  }
}

/**
 * Payer `number` drops out before paying anything: equal and by-choices
 * splits spread their share over everyone who still owes something (the
 * organiser first for odd pesewas), never someone who has paid in full; a
 * custom split, or nobody left owing, gives it to the organiser.
 */
export function dropShare(payers: SplitPayer[], payments: SplitPayment[], number: number, method: SplitMethod): { changes: PayerChange[], movedPesewas: number } | { error: string } {
  const p = payers.find(x => x.number === number)
  if (!p || number === 1) return { error: 'That isn\'t someone else\'s share.' }
  if (p.status !== 'due') return { error: 'That share is settled already.' }
  if (paidBy(payments, p.id) > 0) return { error: 'They\'ve paid towards their share, so they can\'t drop out here. Ask Senchi to refund them.' }
  const share = p.sharePesewas ?? 0
  // Only people who still owe something take it on: someone who has paid in full is never asked again. Nobody: the booker
  const others = payers.filter(x => x.status === 'due' && x.id !== p.id && paidBy(payments, x.id) < (x.sharePesewas ?? 0)).sort((a, b) => a.number - b.number)
  const booker = payers.find(x => x.number === 1)
  const takers = method === 'custom' || !others.length ? (booker ? [booker] : []) : others
  if (!takers.length) return { error: 'Nobody else is left to pay.' }
  const extra = shareOut(share, takers.length)
  return {
    movedPesewas: share,
    changes: [
      ...takers.map((t, i) => ({ id: t.id, sharePesewas: (t.sharePesewas ?? 0) + extra[i]! })),
      { id: p.id, status: 'dropped' as const, sharePesewas: null }
    ]
  }
}

/** Applies changes to a list of payers, for checking the sums */
export const withChanges = (payers: SplitPayer[], changes: PayerChange[]): SplitPayer[] =>
  payers.map(p => ({ ...p, ...Object.fromEntries(Object.entries(changes.find(c => c.id === p.id) ?? {}).filter(([k]) => k !== 'id')) }))

/**
 * A refund spread over several payers (a cancellation, D84): in proportion
 * to what each still has to refund, so each payer gets back their own part.
 * The remainders go to the largest fractions first. One payer: all of it.
 */
export function refundByPayer(amount: number, payers: Array<{ payerId: string, refundable: number }>): Map<string, number> {
  const out = new Map<string, number>()
  const total = payers.reduce((n, p) => n + Math.max(0, p.refundable), 0)
  if (amount <= 0 || total <= 0) return out
  const capped = Math.min(amount, total)
  const shares = scaleTo(payers.map(p => Math.max(0, p.refundable)), capped)
  payers.forEach((p, i) => { if (shares[i]! > 0) out.set(p.payerId, shares[i]!) })
  return out
}
