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
import { ownedAmounts, type RefundRow } from './payments'

export type SplitMethod = 'equal' | 'choices' | 'custom'
/** How an organiser asks for a split: the methods, or a team budget (#103, D219), stored as `custom` with the booking's `team_budget` */
export type SplitAsk = SplitMethod | 'allowance'
export const SPLIT_METHODS: SplitMethod[] = ['equal', 'choices', 'custom']

/** The smallest share: Paystack takes charges from GH₵1 */
export const SPLIT_MIN_PESEWAS = 100
/** How long the group has to pay, and how close to the trip it must be done (D178) */
export const SPLIT_HOURS = 24
export const SPLIT_LEAD_HOURS = 12
/** Less time than this left and splitting isn't offered: pay in one go */
export const SPLIT_MIN_MINUTES = 60

/**
 * The numbers System → Groups and split payment sets (#548, D191): the
 * defaults above, saved as the `groups.split` platform setting. Each has
 * bounds so no saving can make a split unsafe: Paystack's GH₵1 floor, a
 * deadline at least an hour away and never after the trip has started.
 */
export interface SplitSettings {
  /** Hours the group has to pay after the split */
  payHours: number
  /** The deadline is at least this many hours before the trip's first day */
  leadHours: number
  /** Less than this many minutes to the deadline and splitting isn't offered */
  minMinutes: number
  /** The smallest share, in pesewas */
  minSharePesewas: number
  /** How long a booking made from a shared plan holds its places while the organiser chooses how to pay */
  chooseMinutes: number
}
export const SPLIT_DEFAULTS: SplitSettings = { payHours: SPLIT_HOURS, leadHours: SPLIT_LEAD_HOURS, minMinutes: SPLIT_MIN_MINUTES, minSharePesewas: SPLIT_MIN_PESEWAS, chooseMinutes: 15 }
export const SPLIT_BOUNDS: Record<keyof SplitSettings, [number, number]> = {
  payHours: [1, 168],
  leadHours: [0, 72],
  minMinutes: [15, 720],
  minSharePesewas: [100, 100_000],
  chooseMinutes: [15, 120]
}
export const SPLIT_LABELS: Record<keyof SplitSettings, string> = {
  payHours: 'Hours the group has to pay after splitting',
  leadHours: 'Deadline at least this many hours before the trip',
  minMinutes: 'Offer a split only with at least this many minutes to pay',
  minSharePesewas: 'Smallest share (pesewas)',
  chooseMinutes: 'Minutes a group booking is held while the organiser chooses how to pay'
}

/** The settings as saved, checked: every key a whole number inside its bounds, and the time to pay longer than the least time to offer a split */
export function checkSplitSettings(input: unknown, fill = false): { settings: SplitSettings } | { error: string } {
  if (input == null || typeof input !== 'object') return { error: 'Send every setting.' }
  const raw = input as Record<string, unknown>
  const out = { ...SPLIT_DEFAULTS }
  for (const k of Object.keys(SPLIT_DEFAULTS) as Array<keyof SplitSettings>) {
    // A save sends every number (D191: refused whole); only the stored value falls back key by key
    if (raw[k] == null && !fill) return { error: `${SPLIT_LABELS[k]}: missing. Send every setting.` }
    const v = raw[k] ?? SPLIT_DEFAULTS[k]
    const [lo, hi] = SPLIT_BOUNDS[k]
    if (typeof v !== 'number' || !Number.isInteger(v) || v < lo || v > hi) return { error: k === 'minSharePesewas' ? `Smallest share: from GH₵${lo / 100} to GH₵${(hi / 100).toLocaleString('en-GB')}, in whole pesewas.` : `${SPLIT_LABELS[k]}: a whole number from ${lo} to ${hi}.` }
    out[k] = v
  }
  if (out.minMinutes > out.payHours * 60) return { error: 'The least time to offer a split can\'t be longer than the time the group has to pay.' }
  return { settings: out }
}

/** The saved setting as the server uses it: anything that doesn't pass the check falls back to the defaults, whole */
export const splitSettingsFrom = (raw: unknown): SplitSettings => {
  const r = checkSplitSettings(raw ?? {}, true)
  return 'settings' in r ? r.settings : { ...SPLIT_DEFAULTS }
}

const HOUR = 3_600_000

/**
 * When the group must have paid: `payHours` from now, or `leadHours` before
 * the trip's first day (Ghana is GMT), whichever is sooner; for a quote
 * (#534, D221), also no later than the end of its last day. Null when under
 * `minMinutes` is left.
 */
export function splitDeadline(now: Date, onDate: string, s: SplitSettings = SPLIT_DEFAULTS, quoteUntil: string | null = null): Date | null {
  const tripStarts = Date.parse(`${onDate}T00:00:00Z`)
  const quoteEnds = quoteUntil ? Date.parse(`${quoteUntil}T00:00:00Z`) + 24 * HOUR : Infinity
  const at = Math.min(now.getTime() + s.payHours * HOUR, tripStarts - s.leadHours * HOUR, quoteEnds)
  return at - now.getTime() >= s.minMinutes * 60_000 ? new Date(at) : null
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

const tooSmall = (shares: number[], min = SPLIT_MIN_PESEWAS): Shares => shares.some(s => s < min)
  ? { error: `Every share has to be at least ${(min / 100).toFixed(min % 100 ? 2 : 0)} ${min === 100 ? 'cedi' : 'cedis'}. Split it between fewer people.` }
  : { shares }

/** Equal shares for `n` payers; odd pesewas go one each to the first, the organiser first */
export function equalShares(total: number, n: number, min = SPLIT_MIN_PESEWAS): Shares {
  if (n < 2) return { error: 'Choose at least one other person to split with.' }
  return tooSmall(shareOut(total, n), min)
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
  stops: Array<{ product: string, guests?: number, planned?: number | null }> = [],
  min = SPLIT_MIN_PESEWAS
): Shares {
  if (payers < 2) return { error: 'Choose at least one other person to split with.' }
  if (lines.some(l => l.amountPesewas == null)) return { error: 'Every stop needs its price before the group can split by what each joins.' }
  const { parts, unnamedPesewas } = partsByChoices(lines, people, guests, stays, stops)
  const byPayer = Array.from({ length: payers }, () => 0)
  for (const p of people) byPayer[p.payer]! += parts[p.id] ?? 0
  byPayer[0]! += unnamedPesewas
  return tooSmall(scaleTo(byPayer, total), min)
}

/**
 * A team budget (#103, D219): the company (payer 0, the organiser who booked)
 * pays up to `allowance` for each person; each person pays what their part
 * (by what they join, D176, scaled to the total) comes to above it, through
 * whoever pays for them (`people[].payer`, as by choices). Places nobody
 * named and anyone whose payer is the company stay with the company; so does
 * an extra smaller than the smallest share (no charge under it, D191). The
 * company's share is the rest, so the shares add up to the total. A payer
 * left with nothing to pay has share 0: the caller leaves them out.
 * `allowancesPesewas` is the part of the company's share that is the
 * allowances themselves (each person's part up to the allowance, and the
 * places nobody named up to it each); the rest of its share goes beyond them,
 * so its receipt can say so (D220).
 */
export function allowanceShares(
  total: number,
  lines: Array<{ product: string, amountPesewas: number | null }>,
  people: Array<{ id: string, skips: string[], payer: number }>,
  guests: number,
  stays: Set<string>,
  payers: number,
  allowance: number,
  stops: Array<{ product: string, guests?: number, planned?: number | null }> = [],
  min = SPLIT_MIN_PESEWAS
): { shares: number[], partOf: Record<string, number>, allowancesPesewas: number } | { error: string } {
  if (lines.some(l => l.amountPesewas == null)) return { error: 'Every stop needs its price before the team can pay by its budget.' }
  if (!Number.isInteger(allowance) || allowance < 0) return { error: 'The allowance has to be in cedis, like 500.' }
  const { parts, unnamedPesewas } = partsByChoices(lines, people, guests, stays, stops)
  const scaled = scaleTo([...people.map(p => parts[p.id] ?? 0), unnamedPesewas], total)
  const partOf = Object.fromEntries(people.map((p, i) => [p.id, scaled[i]!]))
  const byPayer = Array.from({ length: payers }, () => 0)
  people.forEach((p, i) => {
    if (p.payer > 0) byPayer[p.payer]! += Math.max(0, scaled[i]! - allowance)
  })
  for (let j = 1; j < payers; j++) if (byPayer[j]! < min) byPayer[j] = 0
  byPayer[0] = total - byPayer.slice(1).reduce((n, x) => n + x, 0)
  if (byPayer[0]! < min) return { error: `The company's share would be under ${(min / 100).toFixed(min % 100 ? 2 : 0)} ${min === 100 ? 'cedi' : 'cedis'}: raise the allowance, or split it another way.` }
  const unnamed = Math.max(0, guests - people.length)
  const allowancesPesewas = people.reduce((n, _, i) => n + Math.min(scaled[i]!, allowance), 0) + Math.min(scaled[people.length]!, unnamed * allowance)
  return { shares: byPayer, partOf, allowancesPesewas }
}

/** The allowance per person a team budget gives: the amount per person, or the whole team's budget over the group, rounded down */
export function allowanceOf(budget: { perPersonPesewas?: number | null, totalPesewas?: number | null }, guests: number): number {
  if (budget.perPersonPesewas != null) return budget.perPersonPesewas
  return Math.floor((budget.totalPesewas ?? 0) / Math.max(1, guests))
}

/** Amounts the organiser typed: whole pesewas, at least GH₵1 each, adding up to the total exactly */
export function customShares(total: number, amounts: number[], min = SPLIT_MIN_PESEWAS): Shares {
  if (amounts.length < 2) return { error: 'Choose at least one other person to split with.' }
  if (amounts.some(a => !Number.isInteger(a) || a < 0)) return { error: 'Give each share in cedis, like 250 or 250.50.' }
  const sum = amounts.reduce((n, x) => n + x, 0)
  if (sum !== total) return { error: `The shares come to ${(sum / 100).toFixed(2)} cedis; they have to come to ${(total / 100).toFixed(2)}.` }
  return tooSmall(amounts, min)
}

export type PayerStatus = 'due' | 'covered' | 'dropped'
export interface SplitPayer { id: string, number: number, status: PayerStatus | string, sharePesewas: number | null }
export interface SplitPayment { id: string, payerId: string, amountPesewas: number, status: string, refundHeldAt?: Date | string | null }

/** What a payer has paid: their successful charges, from the payments that count (`ownedAmounts()`, #690) */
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
export const paidTowardShares = (payers: SplitPayer[], payments: SplitPayment[], refunds: RefundRow[]) => {
  const counted = ownedAmounts(payments, refunds)
  return payers.reduce((n, p) => n + Math.min(paidBy(counted, p.id), effectiveShare(p)), 0)
}

/** Whether the shares have brought in the whole total: a split booking is `paid` only then, never on one payer's extra (#690) */
export const splitPaidInFull = (b: { totalPesewas: number | null }, payers: SplitPayer[], payments: SplitPayment[], refunds: RefundRow[]) =>
  b.totalPesewas != null && paidTowardShares(payers, payments, refunds) >= b.totalPesewas

/** How much a payer has paid beyond their share */
export const overpaidBy = (p: SplitPayer, payments: SplitPayment[]) => Math.max(0, paidBy(payments, p.id) - effectiveShare(p, payments))

/** What each payer still owes, and whether the group has paid in full */
export function splitProgress(payers: SplitPayer[], all: SplitPayment[], refunds: RefundRow[]) {
  const payments = ownedAmounts(all, refunds)
  const rows = payers.map(p => {
    const paid = paidBy(payments, p.id)
    return { id: p.id, number: p.number, status: p.status, sharePesewas: effectiveShare(p, payments), paidPesewas: paid, leftPesewas: Math.max(0, effectiveShare(p, payments) - paid) }
  })
  const paid = rows.reduce((n, r) => n + r.paidPesewas, 0)
  return { rows, paidPesewas: paid, leftPesewas: rows.reduce((n, r) => n + r.leftPesewas, 0) }
}

/**
 * How a split is paid, per occasion (#548, D192): `full`, each share all at
 * once by the deadline (D178); or `deposit`, each share's deposit part by the
 * deadline and the rest by the booking's balance date. Deposit parts are the
 * shares scaled to the booking's deposit, so they add up to it exactly. A
 * booking whose deposit is its whole total (inside the balance window, D57)
 * is paid all at once either way.
 */
export type SplitPays = 'full' | 'deposit'

/**
 * Each payer's deposit part: their share as it counts now, scaled to the
 * deposit. Worked out in payer-number order so an odd pesewa lands on the same
 * payer whatever order the rows come in; returned in the order given.
 */
export function depositParts(payers: SplitPayer[], deposit: number) {
  const order = [...payers].sort((a, b) => a.number - b.number)
  const parts = scaleTo(order.map(p => effectiveShare(p)), deposit)
  const byId = new Map(order.map((p, i) => [p.id, parts[i]!]))
  return payers.map(p => byId.get(p.id)!)
}

/**
 * How a split set now is paid (#548, D192): by deposit only when the occasion
 * says so, the deposit is below the total, and the balance date falls after
 * the deadline's day (Ghana is GMT). Otherwise the deposit couldn't come before
 * the balance, so each share is paid all at once by the deadline.
 */
export function paysWhenSplit(pays: SplitPays, b: { depositPesewas: number | null, totalPesewas: number | null, balanceDueDate: string | null }, deadline: Date): SplitPays {
  return pays === 'deposit' && b.depositPesewas != null && b.totalPesewas != null && b.depositPesewas < b.totalPesewas
    && !!b.balanceDueDate && b.balanceDueDate > deadline.toISOString().slice(0, 10)
    ? 'deposit'
    : 'full'
}

/** Whether the booking is collecting deposit parts now: deposit mode, still awaiting payment, and a deposit below the total */
export const inDepositPhase = (b: { status: string, depositPesewas: number | null, totalPesewas: number | null }, pays: SplitPays | null | undefined) =>
  pays === 'deposit' && (b.status === 'awaiting_payment' || b.status === 'quoted') && b.depositPesewas != null && b.totalPesewas != null && b.depositPesewas < b.totalPesewas

/**
 * What to ask a payer for now (#548): what the phase needs (`need`), but never
 * a charge under the smallest share (`min`) nor one that leaves less than it
 * of their share for later; capped at what's left of their share. A deposit
 * part of 30 pesewas, or a few pesewas a dropped share added after someone
 * paid their part, become a charge of at least `min`, or the whole share left.
 */
export function askNow(need: number, shareLeft: number, min: number) {
  if (need <= 0 || shareLeft <= 0) return 0
  const ask = Math.max(need, min)
  return ask >= shareLeft || shareLeft - ask < min ? shareLeft : ask
}

/**
 * What each payer owes now, and whether the booking has what it needs to
 * confirm. In the deposit phase: each payer's deposit part less what they've
 * paid, ready when every part is in. Otherwise: each share less what they've
 * paid, ready when every share is in (each payer counted up to their share).
 * Pass the booking's refunds: a payment held for a person or sent back
 * as late or a second one counts as nothing, and a part sent back isn't counted
 * (#690, D283).
 */
export function splitDue(b: { status: string, depositPesewas: number | null, totalPesewas: number | null }, pays: SplitPays | null | undefined, payers: SplitPayer[], all: SplitPayment[], refunds: RefundRow[], min = 100) {
  const payments = ownedAmounts(all, refunds)
  const deposit = inDepositPhase(b, pays)
  const targets = deposit ? depositParts(payers, b.depositPesewas!) : payers.map(p => effectiveShare(p))
  const rows = payers.map((p, i) => ({ id: p.id, number: p.number, nowPesewas: p.status === 'due' ? askNow(targets[i]! - paidBy(payments, p.id), effectiveShare(p) - paidBy(payments, p.id), min) : 0, targetPesewas: targets[i]! }))
  const ready = payers.every((p, i) => Math.min(paidBy(payments, p.id), effectiveShare(p)) >= targets[i]!)
  return { phase: deposit ? 'deposit' as const : 'share' as const, rows, ready }
}

export interface PayerChange { id: string, sharePesewas?: number | null, status?: PayerStatus }

/**
 * The organiser covers what payer `number` hasn't paid: it moves to the
 * organiser's share, and the payer's share becomes what they paid. Only a
 * payer still due, not the organiser, with something left.
 */
export function coverShare(payers: SplitPayer[], all: SplitPayment[], refunds: RefundRow[], number: number): { changes: PayerChange[], movedPesewas: number } | { error: string } {
  const payments = ownedAmounts(all, refunds)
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
export function dropShare(payers: SplitPayer[], all: SplitPayment[], refunds: RefundRow[], number: number, method: SplitMethod): { changes: PayerChange[], movedPesewas: number } | { error: string } {
  const payments = ownedAmounts(all, refunds)
  const p = payers.find(x => x.number === number)
  if (!p || number === 1) return { error: 'That isn\'t someone else\'s share.' }
  if (p.status !== 'due') return { error: 'That share is settled already.' }
  if (paidBy(payments, p.id) > 0) return { error: 'They\'ve paid towards their share, so they can\'t drop out here. Ask us to refund them.' }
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

/** Amounts Paystack can take, the organiser's first: one under the smallest share goes to the organiser, and if theirs is then too small the largest takes it. Same sum */
function chargeable(amounts: number[], min: number): number[] {
  const out = [...amounts]
  for (let i = 1; i < out.length; i++) {
    if (out[i]! < min) {
      out[0]! += out[i]!
      out[i] = 0
    }
  }
  if (out[0]! > 0 && out[0]! < min && out.length > 1) {
    const largest = out.indexOf(Math.max(...out.slice(1)), 1)
    if (out[largest]! > 0) {
      out[largest]! += out[0]!
      out[0] = 0
    }
  }
  return out
}

/**
 * Each payer's part of a dearer weather change (#642, D288), in proportion
 * to their share, adding up to `more` to the pesewa. Only payers still in the
 * split are asked (a covered or dropped share isn't); a part under the
 * smallest share goes to the organiser, since Paystack can't take it. If the
 * organiser's own would then be too small, the largest part takes it.
 */
export function changeParts(payers: SplitPayer[], more: number, min = SPLIT_MIN_PESEWAS): Array<{ payerId: string, number: number, payPesewas: number }> {
  const order = payers.filter(p => p.number === 1 || (p.status === 'due' && effectiveShare(p) > 0)).sort((a, b) => a.number - b.number)
  const amounts = chargeable(scaleTo(order.map(p => effectiveShare(p)), more), min)
  return order.map((p, i) => ({ payerId: p.id, number: p.number, payPesewas: amounts[i]! })).filter(p => p.payPesewas > 0)
}

/**
 * The shares after a weather change (#642, D288), adding up to the new total
 * to the pesewa. Dearer: each share grows by what its payer paid for the
 * change (`added`). Cheaper: every share shrinks in proportion, and whoever
 * has paid above their new share gets that back, their own money and no one
 * else's (D179). What would leave a payer less to pay than the smallest
 * share goes to the organiser instead.
 */
export function sharesAfterChange(payers: SplitPayer[], all: SplitPayment[], refunds: RefundRow[], newTotal: number, added: Array<{ payerId: string, amountPesewas: number }>, min = SPLIT_MIN_PESEWAS): { changes: PayerChange[], backs: Array<{ payerId: string, amountPesewas: number }> } {
  const payments = ownedAmounts(all, refunds)
  const order = [...payers].sort((a, b) => a.number - b.number)
  const was = order.map(p => effectiveShare(p))
  const now = added.length ? was.map((s, i) => s + added.filter(a => a.payerId === order[i]!.id).reduce((n, a) => n + a.amountPesewas, 0)) : scaleTo(was, newTotal)
  if (!added.length) {
    for (let i = 1; i < now.length; i++) {
      const left = now[i]! - paidBy(payments, order[i]!.id)
      if (left > 0 && left < min) now[i]! -= left
    }
  }
  // The organiser's share is always the rest, so the shares add up whatever was rounded
  now[0] = newTotal - now.slice(1).reduce((n, x) => n + x, 0)
  return {
    changes: order.flatMap((p, i) => now[i] === was[i] ? [] : [{ id: p.id, sharePesewas: now[i]! > 0 ? now[i]! : null }]),
    backs: added.length ? [] : order.flatMap((p, i) => {
      const over = paidBy(payments, p.id) - now[i]!
      // Never more than the share fell by: anything else they paid too much is `overpaidBy()`'s to send
      const back = Math.min(over, was[i]! - now[i]!)
      return back > 0 ? [{ payerId: p.id, amountPesewas: back }] : []
    })
  }
}

/** Who pays what a group's new date costs more (#965, D393): the organiser who booked, or each payer by share as for a weather change (D288) */
export type MoveSharesBy = 'organiser' | 'everyone'

/**
 * The shares once staff move the booking to another day (#965, D393), adding
 * up to the trip's new total to the pesewa. Dearer: what is more goes on the
 * organiser's share, or on everyone's in proportion (`changeParts()`: only
 * payers still in the split). Cheaper: it comes off what is still to pay, in
 * proportion; nobody's share falls below what they have paid, since a move
 * refunds nothing. What a sys-admin refunded to one of them for a cheaper day
 * comes off that share first (`took`). `parts`: each payer's change, for staff to read first.
 */
export function sharesAfterMove(payers: SplitPayer[], all: SplitPayment[], refunds: RefundRow[], newTotal: number, by: MoveSharesBy, min = SPLIT_MIN_PESEWAS, /** By payer: refunded to them for a cheaper day, and coming off the price now (#1062) */ took: Record<string, number> = {}): { changes: PayerChange[], parts: Array<{ number: number, changePesewas: number }> } | { error: string } {
  const payments = ownedAmounts(all, refunds)
  const order = [...payers].sort((a, b) => a.number - b.number)
  const was = order.map(p => effectiveShare(p))
  const more = newTotal - was.reduce((n, x) => n + x, 0)
  let now = was
  if (more > 0) {
    const parts = by === 'everyone' ? changeParts(payers, more, min) : [{ payerId: order[0]!.id, payPesewas: more }]
    now = was.map((s, i) => s + parts.filter(p => p.payerId === order[i]!.id).reduce((n, p) => n + p.payPesewas, 0))
  }
  else if (more < 0) {
    // First what was refunded to someone for it comes off their own share, whoever still owes (#1062, D395)
    const eased = order.map((p, i) => was[i]! - Math.min(was[i]!, took[p.id] ?? 0))
    const fall = newTotal - eased.reduce((n, x) => n + x, 0)
    const left = order.map((p, i) => p.status === 'due' ? Math.max(0, eased[i]! - paidBy(payments, p.id)) : 0)
    const open = left.reduce((n, x) => n + x, 0)
    if (open + fall < 0) return { error: 'The new day costs less than the group has paid. Keep the price, or cancel with the refund the terms allow.' }
    // What Paystack couldn't take from one goes to whoever has most still to pay: never to someone who has paid
    const rest = scaleTo(left, open + fall)
    const most = rest.indexOf(Math.max(...rest))
    for (let i = 0; i < rest.length; i++) {
      if (i !== most && rest[i]! < min) {
        rest[most]! += rest[i]!
        rest[i] = 0
      }
    }
    now = eased.map((s, i) => s - left[i]! + rest[i]!)
  }
  return {
    changes: order.flatMap((p, i) => now[i] === was[i] ? [] : [{ id: p.id, sharePesewas: now[i]! > 0 ? now[i]! : null }]),
    parts: order.flatMap((p, i) => now[i] === was[i] ? [] : [{ number: p.number, changePesewas: now[i]! - was[i]! }])
  }
}
