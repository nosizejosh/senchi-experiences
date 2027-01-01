/**
 * The organiser's reward (#1100, D493): once enough people on a shared plan
 * have paid their own share, the place of whoever booked it is free. Pure and
 * unit-tested (tests/unit/organisers/organiser-reward.test.ts); the server
 * feeds it a booking's own lines and payments, never anything a request says.
 *
 * - It comes out of 82Brands' margin alone. What the partners and the host are
 *   owed, the taxes and Paystack's fee are never touched: where the place
 *   doesn't fit in what is left, there is no reward and nothing promises one.
 * - All or nothing: a place cut down to what fits would tell the organiser our
 *   margin to the pesewa.
 */
import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'
import { lineNetPesewas } from '../../../booking/shared/utils/payouts'
import { SPLIT_MIN_PESEWAS } from '../../../booking/shared/utils/split'

export interface OrganiserRewardRules {
  [k: string]: number | string
  reward: 'on' | 'off'
  /** People who have paid their own share before the place is free, the organiser not counted */
  people: number
  /** How much of the place comes off, in percent */
  percent: number
}

export const ORGANISER_REWARD_RULES: RuleGroup<OrganiserRewardRules> = {
  key: 'organiser_reward',
  title: 'The organiser\'s reward',
  noun: 'the organiser\'s reward',
  intro: 'Whoever books a shared plan gets their own place free once enough people have each paid their own share. The plan says so before anyone pays, and the price changes by itself. It comes out of our margin: never from what a partner or a host is owed, so a trip with too little margin doesn\'t offer it.',
  applies: 'Applies to plans booked from now on. A booking keeps the reward it was made with, so switching it off takes nothing from a group that has booked.',
  fields: [
    { key: 'reward', kind: 'choice', label: 'The organiser\'s reward', options: [{ value: 'off', label: 'Off' }, { value: 'on', label: 'On' }] },
    { key: 'people', kind: 'number', label: 'People who have paid their own share', help: 'The organiser isn\'t counted. Someone who pays for others counts once.', unit: 'count', min: 2, max: 50 },
    { key: 'percent', kind: 'number', label: 'How much of the organiser\'s place comes off', help: 'A place is the trip\'s price a person.', unit: 'percent', min: 10, max: 100 }
  ],
  defaults: { reward: 'off', people: 8, percent: 100 }
}

/** The reason kept beside the money off on a booking that had no code; a code is letters and digits, so nobody can type or make this one */
export const ORGANISER_PLACE = 'organiser-place'

/** The reward as a booking keeps it (`booking.rules.organiser_reward`), with Paystack's fee as it was, so what the plan promised is what is worked out later */
export interface RewardTerms { people: number, percent: number, feeBp: number, /** Its day was changed by a person who was told the place no longer fits (#1334) */ dayChanged?: true }

/** The terms a booking was made with, or null when it has none */
export function rewardTermsOf(rules: unknown): RewardTerms | null {
  const r = (rules as Record<string, unknown> | null | undefined)?.organiser_reward as Record<string, unknown> | undefined
  return r && [r.people, r.percent, r.feeBp].every(n => typeof n === 'number' && Number.isInteger(n) && n >= 0) && Number(r.people) >= 1
    ? { people: Number(r.people), percent: Number(r.percent), feeBp: Number(r.feeBp), ...(r.dayChanged ? { dayChanged: true as const } : {}) }
    : null
}

export interface RewardLine {
  amountPesewas: number | null
  /** Supplied by someone other than the host */
  partner: boolean
  units: number | null
  unitNetPesewas: number | null
  netPesewas: number | null
  /** Swapped out for the weather: what whoever ran it is still owed, and no longer its whole rate; null when that isn't known */
  keptPesewas?: number | null
}

/**
 * What isn't ours of a trip's price: each partner's rate, and the host's own
 * stops at their full price (the host is paid that whatever a guest was given
 * off, D328). Null when a stop has no price or a partner's rate isn't known:
 * then nobody can say what is left.
 */
export function owedPesewas(lines: RewardLine[]): number | null {
  let owed = 0
  for (const l of lines) {
    const n = l.keptPesewas !== undefined ? l.keptPesewas : l.amountPesewas == null ? null : l.partner ? lineNetPesewas(l) : l.amountPesewas
    if (n == null) return null
    owed += n
  }
  return owed
}

export interface RewardTrip {
  lines: RewardLine[]
  /** The trip's price now, after any code, without in-stay orders */
  totalPesewas: number | null
  guests: number
  /** The taxes in that price: counted whole, the host's included, so what is left is never overstated */
  taxesPesewas: number
  /** Given back by hand and still counted as paid (a goodwill): it has left what is ours already */
  givenBackPesewas?: number
}

/**
 * What is left for 82Brands of a trip's price: below 0, what is owed on it is
 * more than it brings in. Null when nobody can say (`owedPesewas()`).
 */
export function leftForUs(t: RewardTrip, feeBp: number): number | null {
  const owed = owedPesewas(t.lines)
  if (owed == null || t.totalPesewas == null) return null
  return t.totalPesewas - (t.givenBackPesewas ?? 0) - owed - t.taxesPesewas - Math.ceil(t.totalPesewas * feeBp / 10_000)
}

/**
 * What comes off for the organiser's place, or 0 when it doesn't fit in what
 * is ours. `share`: what the organiser is to pay, once the bill is split; the
 * place never takes off more, and a rest under the GH₵1 Paystack can charge
 * goes with it. Before the split there is room kept for that rest, so a place
 * the plan promised still fits after it.
 */
export function rewardPesewas(t: RewardTrip, terms: RewardTerms, share?: number): number {
  const left = leftForUs(t, terms.feeBp)
  if (left == null || !t.lines.length || t.totalPesewas == null || t.totalPesewas <= 0 || t.guests < 1) return 0
  let off = Math.ceil(Math.ceil(t.totalPesewas / t.guests) * terms.percent / 100)
  if (share != null) off = share - off < SPLIT_MIN_PESEWAS ? share : off
  const rest = share == null ? SPLIT_MIN_PESEWAS - 1 : 0
  return off > 0 && left >= off + rest ? off : 0
}

/**
 * What changing a trip's day or a stop does to the reward (#1334):
 * - `short`: the place is off the price already, and the new price is below
 *   what is owed by `shortPesewas` (null when a rate it needs isn't known);
 * - `lost`: the plan promises the place, nobody has it yet, and it fitted
 *   before but not after.
 * Null when it is as it was, or better: a change that isn't to blame isn't
 * stopped. `share`: the organiser's, before and after.
 */
export type RewardChange = { kind: 'short', shortPesewas: number | null } | { kind: 'lost' }
export function rewardAfterChange(o: { given: boolean, terms: RewardTerms, before: RewardTrip, after: RewardTrip, share?: { before: number, after: number } }): RewardChange | null {
  if (!o.given) return rewardPesewas(o.before, o.terms, o.share?.before) && !rewardPesewas(o.after, o.terms, o.share?.after) ? { kind: 'lost' } : null
  const was = leftForUs(o.before, o.terms.feeBp)
  const now = leftForUs(o.after, o.terms.feeBp)
  if (now == null) return was == null ? null : { kind: 'short', shortPesewas: null }
  return now < 0 && (was == null || now < was) ? { kind: 'short', shortPesewas: -now } : null
}
/** What a person ticked when told of it, so nothing else is saved on their word */
export const rewardChangeKey = (c: RewardChange): string => c.kind === 'short' ? `short:${c.shortPesewas ?? 'unknown'}` : 'lost'

export interface RewardPayer { number: number, status: string, sharePesewas: number | null, paidPesewas: number }

/** How many people have paid the whole of their own share: not the organiser, nor a share someone covered */
export const paidOwnShare = (payers: RewardPayer[]) =>
  payers.filter(p => p.number !== 1 && p.status === 'due' && (p.sharePesewas ?? 0) > 0 && p.paidPesewas >= p.sharePesewas!).length

/** How many could still count: everyone paying a share of their own but the organiser */
export const payingOwnShare = (payers: RewardPayer[]) =>
  payers.filter(p => p.number !== 1 && p.status === 'due' && (p.sharePesewas ?? 0) > 0).length

/**
 * What the plan's page says about it, to people in the plan:
 * - `small`: too few of them yet, so nothing is promised;
 * - `priced`: the host prices the day first;
 * - `ahead`: on, and nobody has split the bill yet;
 * - `counting`: `paid` of `people` have paid;
 * - `short`: this split has too few people paying;
 * - `whole`: the bill is being paid in one go, or it is too late to split it;
 * - `gone`: money given back on the trip since has left no room for it;
 * - `moved`: a person changed its day, and the new one has no room for it (#1334);
 * - `given`.
 */
export interface OrganiserRewardView {
  state: 'small' | 'priced' | 'ahead' | 'counting' | 'short' | 'whole' | 'gone' | 'moved' | 'given'
  people: number
  percent: number
  paid: number
  /** First name of whoever booked; null before the plan is booked */
  who: string | null
  /** The person reading it is the one it is for: whoever booked, or before that the only organiser */
  mine: boolean
  /** Not booked yet, and more than one organiser could */
  several: boolean
}

const NUMBERS = ['none', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']
const count = (n: number) => NUMBERS[n] ?? String(n)
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** The two lines on the plan's page */
export function rewardWords(v: OrganiserRewardView): { title: string, line: string } {
  const place = v.mine ? 'your place' : v.who ? `${v.who}'s place` : v.several ? 'the place of whichever organiser books' : 'the organiser\'s place'
  const off = v.percent === 100 ? `${cap(place)} is free` : `${v.percent}% off ${place}`
  const others = `${count(v.people)} ${v.mine ? 'others' : 'people'}`
  const promise = `${off} once ${others} have paid`
  const same = 'Nobody else pays more for it.'
  switch (v.state) {
    case 'small': return { title: `A reward for ${v.mine ? 'you' : 'the organiser'}, for bigger groups`, line: `With ${v.people + 1} or more of you, ${v.percent === 100 ? `${place} could be free` : `there could be ${v.percent}% off ${place}`}. I'll say here if this trip has it.` }
    case 'priced': return { title: `There may be a reward for ${v.mine ? 'you' : 'the organiser'}`, line: 'The host prices this day first. I\'ll say here once the price is in.' }
    case 'ahead': return { title: promise, line: v.mine ? `Book, then split the bill so each person pays their own share. ${same}` : `Each person pays their own share. ${same}` }
    case 'counting': return { title: promise, line: `${v.paid ? `${cap(count(v.paid))} of ${count(v.people)} so far` : 'Nobody has yet'}. ${same}` }
    case 'short': return { title: promise, line: `Fewer than ${count(v.people)} people are paying a share of this bill, so it won't happen on this one.` }
    case 'whole': return { title: promise, line: 'This bill is being paid in one go, so it won\'t happen on this one.' }
    case 'gone':
    case 'moved': return { title: `There is no longer ${v.percent === 100 ? 'a free place' : 'money off a place'} on this trip`, line: v.state === 'moved' ? 'Its day changed since, and the new day\'s price has no room for it.' : 'Money was given back on it since, and that left no room for both.' }
    case 'given': return { title: `${off}`, line: `${cap(count(v.people))} people paid their share. ${same}` }
  }
}
