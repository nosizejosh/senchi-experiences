/** The organiser's reward (#1100, D493): amounts worked out by hand, in pesewas */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { MONEY_OFF, moneyOff } from '../../../layers/catalogue/shared/utils/quote'
import { normaliseCode } from '../../../layers/catalogue/shared/utils/promo'
import { ORGANISER_PLACE, ORGANISER_REWARD_RULES, leftForUs, owedPesewas, paidOwnShare, payingOwnShare, rewardAfterChange, rewardChangeKey, rewardPesewas, rewardTermsOf, rewardWords, type RewardLine, type RewardTrip } from '../../../layers/organisers/shared/utils/organiserReward'
import { checkRules } from '../../../layers/shared/shared/utils/ruleSettings'

const root = join(__dirname, '../../..')
const free = { people: 8, percent: 100, feeBp: 0 }
/** Nine people at GH₵100 on a partner's stop whose rate is GH₵`net` each */
const trip = (net: number, more: Partial<RewardTrip> = {}): RewardTrip => ({ lines: [{ amountPesewas: 90_000, partner: true, units: 9, unitNetPesewas: net * 100, netPesewas: null }], totalPesewas: 90_000, guests: 9, taxesPesewas: 0, ...more })
const own: RewardLine = { amountPesewas: 50_000, partner: false, units: 1, unitNetPesewas: null, netPesewas: null }

describe('what comes off for the organiser\'s place', () => {
  it('is one place, whole, when what is ours covers it', () => {
    expect(rewardPesewas(trip(80), free)).toBe(10_000)
    expect(rewardPesewas(trip(80), { ...free, percent: 50 })).toBe(5_000)
  })

  it('never takes the booking below what its partners are owed: to the pesewa, and nothing rather than a part', () => {
    // The organiser's share is the place: 80,000 is left. Owed at 88.88 each is 79,992; at 88.89, 80,001
    expect(rewardPesewas(trip(88.88), free, 10_000)).toBe(10_000)
    expect(rewardPesewas(trip(88.89), free, 10_000)).toBe(0)
  })

  it('before the split keeps room for a rest too small to charge, so what the plan promised still fits after it', () => {
    // 80,000 less 99 is 79,901: 88.77 each is 79,893, 88.78 is 79,902
    expect(rewardPesewas(trip(88.77), free)).toBe(10_000)
    expect(rewardPesewas(trip(88.78), free)).toBe(0)
    expect(rewardPesewas(trip(88.77), free, 10_099)).toBe(10_099)
  })

  it('counts money given back on the trip as gone', () => {
    expect(rewardPesewas(trip(80, { givenBackPesewas: 8_000 }), free, 10_000)).toBe(10_000)
    expect(rewardPesewas(trip(80, { givenBackPesewas: 8_001 }), free, 10_000)).toBe(0)
  })

  it('counts the taxes, Paystack\'s fee and the host\'s own stops as not ours', () => {
    expect(rewardPesewas(trip(80, { taxesPesewas: 8_000 }), free, 10_000)).toBe(10_000)
    expect(rewardPesewas(trip(80, { taxesPesewas: 8_001 }), free, 10_000)).toBe(0)
    // 1.95% of 90,000 is 1,755: 80,000 left, 78,245 at most owed
    expect(rewardPesewas(trip(86.93), { ...free, feeBp: 195 }, 10_000)).toBe(10_000)
    expect(rewardPesewas(trip(86.95), { ...free, feeBp: 195 }, 10_000)).toBe(0)
    // A trip of the host's own stops alone has nothing of ours in it
    expect(rewardPesewas(trip(80, { lines: [own], totalPesewas: 50_000 }), free)).toBe(0)
  })

  it('is nothing while a price or a partner\'s rate isn\'t known', () => {
    expect(owedPesewas([own, { ...own, partner: true }])).toBeNull()
    expect(owedPesewas([{ ...own, amountPesewas: null }])).toBeNull()
    expect(rewardPesewas(trip(80, { totalPesewas: null }), free)).toBe(0)
    expect(rewardPesewas(trip(80, { lines: [] }), free)).toBe(0)
  })

  it('pays a stay whose nights have different rates by its total', () => {
    expect(owedPesewas([{ amountPesewas: 90_000, partner: true, units: 3, unitNetPesewas: 20_000, netPesewas: 70_000 }])).toBe(70_000)
  })

  it('takes off no more than the organiser\'s share, and leaves nothing too small to charge', () => {
    expect(rewardPesewas(trip(80), free, 6_000)).toBe(6_000)
    expect(rewardPesewas(trip(80), free, 10_001)).toBe(10_001)
    expect(rewardPesewas(trip(80), free, 10_100)).toBe(10_000)
    expect(rewardPesewas(trip(80), free, 30_000)).toBe(10_000)
    // The rest it takes along is held to what is owed too: 90,000 - 10,008 is under 79,992
    expect(rewardPesewas(trip(88.88), free, 10_050)).toBe(0)
  })
})

describe('a new day, or a stop changed for the weather, on a trip with the reward (#1334)', () => {
  const terms = { people: 2, percent: 100, feeBp: 195 }
  /** The same trip with the place off: nine at GH₵`price`, less GH₵100 */
  const given = (price: number, net = 75) => trip(net, { lines: [{ amountPesewas: price * 900, partner: true, units: 9, unitNetPesewas: net * 100, netPesewas: null }], totalPesewas: price * 900 - 10_000 })
  const change = (before: RewardTrip, after: RewardTrip) => rewardAfterChange({ given: true, terms, before, after })

  it('is silent while what is owed is covered, and says by how much it isn\'t', () => {
    // GH₵90 each: 71,000 left of it, less 1,385 to Paystack, against 67,500
    expect(leftForUs(given(90), 195)).toBe(2_115)
    expect(change(given(100), given(90))).toBeNull()
    // GH₵87: 68,300 less 1,332 is 532 under
    expect(change(given(100), given(87))).toEqual({ kind: 'short', shortPesewas: 532 })
    expect(rewardChangeKey({ kind: 'short', shortPesewas: 532 })).toBe('short:532')
  })
  it('doesn\'t stop a change that isn\'t to blame: a trip already short that gets no worse', () => {
    expect(change(given(80), given(87))).toBeNull()
    expect(change(given(80), given(80))).toBeNull()
    expect(change(given(87), given(80))).toMatchObject({ kind: 'short' })
  })
  it('says so when a rate it needs isn\'t known any more', () => {
    const unknown = { ...given(100), lines: [{ ...given(100).lines[0]!, unitNetPesewas: null }] }
    expect(change(given(100), unknown)).toEqual({ kind: 'short', shortPesewas: null })
    expect(change(unknown, unknown)).toBeNull()
  })
  it('a place only promised is lost when it fitted before and doesn\'t after', () => {
    const was = trip(80)
    const less = { ...trip(80), totalPesewas: 75_000 }
    expect(rewardAfterChange({ given: false, terms: free, before: was, after: less })).toEqual({ kind: 'lost' })
    expect(rewardAfterChange({ given: false, terms: free, before: less, after: less })).toBeNull()
    expect(rewardAfterChange({ given: false, terms: free, before: less, after: was })).toBeNull()
    // By the organiser's own share, as it is then
    expect(rewardAfterChange({ given: false, terms: free, before: was, after: { ...was, totalPesewas: 80_900 }, share: { before: 10_000, after: 9_000 } })).toEqual({ kind: 'lost' })
  })
  it('a stop swapped for the weather counts as what its partner keeps, not its whole rate', () => {
    expect(owedPesewas([{ amountPesewas: 90_000, partner: true, units: 9, unitNetPesewas: 8_000, netPesewas: null, keptPesewas: 36_000 }, own])).toBe(86_000)
    expect(owedPesewas([{ ...own, keptPesewas: 0 }])).toBe(0)
    expect(owedPesewas([{ ...own, keptPesewas: null }])).toBeNull()
  })
})

describe('the test plan\'s gorge walk (Groups T)', () => {
  const walk: RewardTrip = { lines: [{ amountPesewas: 70_500, partner: true, units: 3, unitNetPesewas: 20_000, netPesewas: null }], totalPesewas: 70_500, guests: 3, taxesPesewas: 0 }
  it('gives a quarter of a place to three people, and has no room for a whole one', () => {
    expect(rewardPesewas(walk, { people: 2, percent: 25, feeBp: 195 })).toBe(5_875)
    expect(rewardPesewas(walk, { people: 2, percent: 100, feeBp: 195 })).toBe(0)
  })
  it('gives a whole one to nine', () => expect(rewardPesewas({ ...walk, lines: [{ ...walk.lines[0]!, amountPesewas: 211_500, units: 9 }], totalPesewas: 211_500, guests: 9 }, { people: 8, percent: 100, feeBp: 195 })).toBe(23_500))
})

describe('who has paid', () => {
  const p = (number: number, sharePesewas: number | null, paidPesewas: number, status = 'due') => ({ number, status, sharePesewas, paidPesewas })
  it('counts a whole share of one\'s own: not the organiser\'s, a part, a covered or a dropped one', () => {
    const payers = [p(1, 100, 100), p(2, 100, 100), p(3, 100, 99), p(4, 100, 250), p(5, 50, 50, 'covered'), p(6, null, 0, 'dropped'), p(7, null, 0)]
    expect(paidOwnShare(payers)).toBe(2)
    expect(payingOwnShare(payers)).toBe(3)
  })
})

describe('the quote engine takes it off', () => {
  it('lists what may come off once, a code first', () => {
    expect(MONEY_OFF).toEqual(['code', 'organiser_reward'])
    expect(moneyOff(90_000, { organiser_reward: 10_000, code: 5_000 })).toEqual({ off: { code: 5_000, organiser_reward: 10_000 }, discountPesewas: 15_000, totalPesewas: 75_000 })
    expect(moneyOff(8_000, { code: 5_000, organiser_reward: 10_000 })).toEqual({ off: { code: 5_000, organiser_reward: 3_000 }, discountPesewas: 8_000, totalPesewas: 0 })
    expect(moneyOff(8_000, { code: -5, organiser_reward: null }).totalPesewas).toBe(8_000)
  })
})

describe('the settings', () => {
  it('start off, at eight people and the whole place, and refuse what is out of bounds', () => {
    expect(ORGANISER_REWARD_RULES.defaults).toEqual({ reward: 'off', people: 8, percent: 100 })
    expect(checkRules(ORGANISER_REWARD_RULES, { reward: 'on', people: 1, percent: 100 })).toHaveProperty('error')
    expect(checkRules(ORGANISER_REWARD_RULES, { reward: 'on', people: 8, percent: 101 })).toHaveProperty('error')
  })
  it('a booking made without it has none, whatever is set since', () => {
    expect(rewardTermsOf(null)).toBeNull()
    expect(rewardTermsOf({ planner_day: {} })).toBeNull()
    expect(rewardTermsOf({ organiser_reward: { people: 0, percent: 100, feeBp: 195 } })).toBeNull()
    expect(rewardTermsOf({ organiser_reward: { people: 8, percent: 100, feeBp: 195 } })).toEqual({ people: 8, percent: 100, feeBp: 195 })
    expect(rewardTermsOf({ organiser_reward: { people: 8, percent: 100, feeBp: 195, dayChanged: 1 } })?.dayChanged).toBe(true)
  })
  it('its reason on a booking is no code anyone can type', () => {
    expect(normaliseCode(ORGANISER_PLACE)).not.toBe(ORGANISER_PLACE)
  })
})

describe('what the plan says', () => {
  const v = { state: 'ahead' as const, people: 8, percent: 100, paid: 0, who: null, mine: true, several: false }
  it('says it before anyone pays, to the organiser and to everyone else', () => {
    expect(rewardWords(v).title).toBe('Your place is free once eight others have paid')
    expect(rewardWords({ ...v, mine: false }).title).toBe('The organiser\'s place is free once eight people have paid')
    expect(rewardWords({ ...v, state: 'counting', paid: 5, mine: false, who: 'Ama' })).toEqual({ title: 'Ama\'s place is free once eight people have paid', line: 'Five of eight so far. Nobody else pays more for it.' })
    expect(rewardWords({ ...v, state: 'counting' }).line).toBe('Nobody has yet. Nobody else pays more for it.')
    expect(rewardWords({ ...v, percent: 50 }).title).toBe('50% off your place once eight others have paid')
    expect(rewardWords({ ...v, state: 'given' }).title).toBe('Your place is free')
  })
  it('with several organisers, promises it to whichever books, not to each', () => {
    expect(rewardWords({ ...v, mine: false, several: true }).title).toBe('The place of whichever organiser books is free once eight people have paid')
  })
  it('says so when it can no longer happen', () => {
    expect(rewardWords({ ...v, state: 'whole' }).line).toMatch(/won't happen/)
    expect(rewardWords({ ...v, state: 'gone' }).title).toBe('There is no longer a free place on this trip')
    expect(rewardWords({ ...v, state: 'moved' })).toEqual({ title: 'There is no longer a free place on this trip', line: 'Its day changed since, and the new day\'s price has no room for it.' })
  })
  it('promises nothing while it can\'t be known', () => {
    for (const state of ['small', 'priced'] as const) expect(Object.values(rewardWords({ ...v, state })).join(' ')).not.toMatch(/is free/)
  })
  it('never carries an amount: what fits is our margin', () => {
    expect(readFileSync(join(root, 'layers/organisers/shared/utils/organiserReward.ts'), 'utf8').match(/export interface OrganiserRewardView \{[\s\S]*?\n\}/)![0]).not.toMatch(/Pesewas/)
  })
})
