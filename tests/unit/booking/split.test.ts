/**
 * Split payment (#101, D177, D178): shares always add up to the total, to
 * the pesewa; covering and dropping out keep them adding up; the deadline;
 * a cancellation's refund goes back to each payer in proportion.
 */
import { describe, expect, it } from 'vitest'
import { choicesShares, coverShare, customShares, dropShare, effectiveShare, equalShares, overpaidBy, paidTowardShares, refundByPayer, scaleTo, sharesAfterMove, splitDeadline, splitDue, splitPaidInFull, splitProgress, withChanges, type SplitPayer, type SplitPayment } from '../../../layers/booking/shared/utils/split'

const sum = (a: number[]) => a.reduce((n, x) => n + x, 0)

describe('shares add up to the total', () => {
  it('equal: odd pesewas go one each to the first payers, the organiser first', () => {
    expect(equalShares(100_001, 3)).toEqual({ shares: [33_334, 33_334, 33_333] })
    expect(equalShares(1000, 1)).toEqual({ error: 'Choose at least one other person to split with.' })
    expect(equalShares(250, 3)).toEqual({ error: 'Every share has to be at least 1 cedi. Split it between fewer people.' })
  })
  it('by choices: each pays for themselves and the people they added; unnamed places go to the organiser', () => {
    const lines = [{ product: 'transfer', amountPesewas: 140_800 }, { product: 'cruise', amountPesewas: 4 * 41_100 }]
    const people = [
      { id: 'ama', skips: [], payer: 0 },
      { id: 'kwame', skips: ['cruise'], payer: 1 },
      { id: 'kofi', skips: ['cruise'], payer: 0 } // Ama added Kofi, so she pays for him
    ]
    const r = choicesShares(305_200, lines, people, 6, new Set(), 2)
    expect('shares' in r && sum(r.shares)).toBe(305_200)
    expect(r).toEqual({ shares: [281_733, 23_467] })
  })
  it('by choices scales to a total an offer code made smaller', () => {
    const r = choicesShares(90_000, [{ product: 'x', amountPesewas: 100_000 }], [{ id: 'a', skips: [], payer: 0 }, { id: 'b', skips: [], payer: 1 }], 2, new Set(), 2)
    expect(r).toEqual({ shares: [45_000, 45_000] })
  })
  it('by choices needs every stop priced', () => {
    expect(choicesShares(100, [{ product: 'x', amountPesewas: null }], [], 2, new Set(), 2)).toEqual({ error: 'Every stop needs its price before the group can split by what each joins.' })
  })
  it('custom: must add up exactly', () => {
    expect(customShares(100_000, [60_000, 40_000])).toEqual({ shares: [60_000, 40_000] })
    expect(customShares(100_000, [60_000, 30_000])).toEqual({ error: 'The shares come to 900.00 cedis; they have to come to 1000.00.' })
    expect(customShares(100_000, [99_950, 50])).toEqual({ error: 'Every share has to be at least 1 cedi. Split it between fewer people.' })
    expect(customShares(100_000, [60_000.5, 39_999.5])).toEqual({ error: 'Give each share in cedis, like 250 or 250.50.' })
  })
  it('scaling keeps proportions and the sum', () => {
    expect(scaleTo([1, 1, 1], 100)).toEqual([34, 33, 33])
    expect(scaleTo([0, 0], 101)).toEqual([51, 50])
    expect(sum(scaleTo([3, 7, 11], 999))).toBe(999)
  })
})

const payers: SplitPayer[] = [
  { id: 'p1', number: 1, status: 'due', sharePesewas: 40_000 },
  { id: 'p2', number: 2, status: 'due', sharePesewas: 30_000 },
  { id: 'p3', number: 3, status: 'due', sharePesewas: 30_000 }
]
const effective = (ps: SplitPayer[], pays: SplitPayment[]) => sum(ps.map(p => effectiveShare(p, pays)))

describe('covering and dropping out keep the total', () => {
  it('the organiser covers what someone hasn\'t paid', () => {
    const pays: SplitPayment[] = [{ id: 'pay', payerId: 'p2', amountPesewas: 10_000, status: 'success' }]
    const r = coverShare(payers, pays, [], 2)
    expect(r).toEqual({ movedPesewas: 20_000, changes: [{ id: 'p1', sharePesewas: 60_000 }, { id: 'p2', status: 'covered', sharePesewas: 10_000 }] })
    if ('changes' in r) expect(effective(withChanges(payers, r.changes), pays)).toBe(100_000)
    expect(coverShare(payers, [{ id: 'pay', payerId: 'p2', amountPesewas: 30_000, status: 'success' }], [], 2)).toEqual({ error: 'They\'ve paid their share.' })
    expect(coverShare(payers, [], [], 1)).toEqual({ error: 'That isn\'t someone else\'s share.' })
  })
  it('covering someone who paid nothing', () => {
    const r = coverShare(payers, [], [], 3)
    expect(r).toEqual({ movedPesewas: 30_000, changes: [{ id: 'p1', sharePesewas: 70_000 }, { id: 'p3', status: 'covered', sharePesewas: null }] })
    if ('changes' in r) expect(effective(withChanges(payers, r.changes), [])).toBe(100_000)
  })
  it('dropping out spreads the share over the others; custom gives it to the organiser', () => {
    const eq = dropShare(payers, [], [], 3, 'equal')
    expect(eq).toEqual({ movedPesewas: 30_000, changes: [{ id: 'p1', sharePesewas: 55_000 }, { id: 'p2', sharePesewas: 45_000 }, { id: 'p3', status: 'dropped', sharePesewas: null }] })
    if ('changes' in eq) expect(effective(withChanges(payers, eq.changes), [])).toBe(100_000)
    const cu = dropShare(payers, [], [], 2, 'custom')
    expect(cu).toEqual({ movedPesewas: 30_000, changes: [{ id: 'p1', sharePesewas: 70_000 }, { id: 'p2', status: 'dropped', sharePesewas: null }] })
    expect(dropShare(payers, [{ id: 'pay', payerId: 'p2', amountPesewas: 1, status: 'success' }], [], 2, 'equal')).toEqual({ error: 'They\'ve paid towards their share, so they can\'t drop out here. Ask us to refund them.' })
  })
  it('someone who has paid in full never takes on a share that drops out; with nobody else owing, the organiser does', () => {
    const paidP2: SplitPayment[] = [{ id: 'pay', payerId: 'p2', amountPesewas: 30_000, status: 'success' }]
    expect(dropShare(payers, paidP2, [], 3, 'equal')).toEqual({ movedPesewas: 30_000, changes: [{ id: 'p1', sharePesewas: 70_000 }, { id: 'p3', status: 'dropped', sharePesewas: null }] })
    const allPaid: SplitPayment[] = [...paidP2, { id: 'pay', payerId: 'p1', amountPesewas: 40_000, status: 'success' }]
    expect(dropShare(payers, allPaid, [], 3, 'equal')).toEqual({ movedPesewas: 30_000, changes: [{ id: 'p1', sharePesewas: 70_000 }, { id: 'p3', status: 'dropped', sharePesewas: null }] })
  })
  it('a payer whose share rose between two checkouts: the part beyond their share is extra', () => {
    const rose = withChanges(payers, [{ id: 'p2', sharePesewas: 45_000 }])
    const both: SplitPayment[] = [{ id: 'pay', payerId: 'p2', amountPesewas: 30_000, status: 'success' }, { id: 'pay', payerId: 'p2', amountPesewas: 45_000, status: 'success' }]
    expect(overpaidBy(rose[1]!, both)).toBe(30_000)
    expect(paidTowardShares(rose, both, [])).toBe(45_000)
  })
  it('money from someone covered or dropped afterwards is extra: it never stands in for a share', () => {
    const covered = withChanges(payers, (coverShare(payers, [], [], 3) as { changes: never[] }).changes)
    const late: SplitPayment[] = [{ id: 'pay', payerId: 'p3', amountPesewas: 30_000, status: 'success' }]
    expect(paidTowardShares(covered, late, [])).toBe(0)
    expect(overpaidBy(covered.find(p => p.id === 'p3')!, late)).toBe(30_000)
    const twice: SplitPayment[] = [{ id: 'pay', payerId: 'p2', amountPesewas: 30_000, status: 'success' }, { id: 'pay', payerId: 'p2', amountPesewas: 30_000, status: 'success' }]
    expect(paidTowardShares(payers, twice, [])).toBe(30_000)
    expect(overpaidBy(payers[1]!, twice)).toBe(30_000)
  })
  it('progress: what is paid and left; a failed charge counts for nothing', () => {
    const pays: SplitPayment[] = [{ id: 'pay', payerId: 'p2', amountPesewas: 30_000, status: 'success' }, { id: 'pay', payerId: 'p3', amountPesewas: 30_000, status: 'failed' }]
    const pr = splitProgress(payers, pays, [])
    expect(pr.paidPesewas).toBe(30_000)
    expect(pr.leftPesewas).toBe(70_000)
    expect(pr.rows.find(r => r.id === 'p2')?.leftPesewas).toBe(0)
  })
})

describe('the deadline', () => {
  it('24 hours, or 12 hours before the trip\'s first day, whichever is sooner; none with under an hour left', () => {
    const now = new Date('2027-03-01T10:00:00Z')
    expect(splitDeadline(now, '2027-03-10')?.toISOString()).toBe('2027-03-02T10:00:00.000Z')
    expect(splitDeadline(now, '2027-03-02')?.toISOString()).toBe('2027-03-01T12:00:00.000Z')
    expect(splitDeadline(new Date('2027-03-01T11:30:00Z'), '2027-03-02')).toBeNull()
  })
})

describe('refunds go back to each payer', () => {
  it('in proportion to what each has to refund', () => {
    expect([...refundByPayer(50_000, [{ payerId: 'a', refundable: 60_000 }, { payerId: 'b', refundable: 40_000 }])]).toEqual([['a', 30_000], ['b', 20_000]])
    expect([...refundByPayer(10_001, [{ payerId: 'a', refundable: 1 }, { payerId: 'b', refundable: 1 }, { payerId: 'c', refundable: 1 }])]).toEqual([['a', 1], ['b', 1], ['c', 1]])
    expect(sum([...refundByPayer(1_000, [{ payerId: 'a', refundable: 333 }, { payerId: 'b', refundable: 667 }]).values()])).toBe(1_000)
  })
})

describe('a split quote (#534, D221)', () => {
  it('is due by the end of the quote\'s last day when that is sooner', () => {
    const now = new Date('2027-01-01T10:00:00Z')
    expect(splitDeadline(now, '2027-01-20', undefined, '2027-01-01')?.toISOString()).toBe('2027-01-02T00:00:00.000Z')
    expect(splitDeadline(now, '2027-01-20', undefined, '2027-01-05')?.toISOString()).toBe('2027-01-02T10:00:00.000Z')
    expect(splitDeadline(new Date('2027-01-01T23:30:00Z'), '2027-01-20', undefined, '2027-01-01')).toBeNull()
  })
})

describe('a split quote paid by deposit (#534, D221, D192)', () => {
  it('asks for the deposit parts while the quote waits, as a held booking does', () => {
    const payers = [{ id: 'a', number: 1, status: 'due', sharePesewas: 60_000 }, { id: 'b', number: 2, status: 'due', sharePesewas: 40_000 }]
    const b = { status: 'quoted', depositPesewas: 30_000, totalPesewas: 100_000 }
    const due = splitDue(b, 'deposit', payers, [], [])
    expect(due.phase).toBe('deposit')
    expect(due.rows.map(r => r.nowPesewas)).toEqual([18_000, 12_000])
    expect(splitDue({ ...b, status: 'confirmed' }, 'deposit', payers, [{ id: 'pay', payerId: 'a', amountPesewas: 18_000, status: 'success' }, { id: 'pay', payerId: 'b', amountPesewas: 12_000, status: 'success' }], []).phase).toBe('share')
  })
})

describe('money that never belonged to a share counts as nothing (#690, D283)', () => {
  // Three friends share GH₵1,000; Kwame's share rose by GH₵200 with a dearer change after his GH₵300 was in
  const payers = [{ id: 'p1', number: 1, status: 'due', sharePesewas: 40_000 }, { id: 'p2', number: 2, status: 'due', sharePesewas: 50_000 }, { id: 'p3', number: 3, status: 'due', sharePesewas: 30_000 }]
  const b = { status: 'confirmed', depositPesewas: 36_000, totalPesewas: 120_000 }
  const share: SplitPayment = { id: 'share', payerId: 'p2', amountPesewas: 30_000, status: 'success' }
  const late: SplitPayment = { id: 'late', payerId: 'p2', amountPesewas: 20_000, status: 'success' }
  const refund = (status: string, reason: string, amountPesewas = 20_000) => ({ paymentId: 'late', amountPesewas, status, reason })
  const kwame = (payments: SplitPayment[], refunds: ReturnType<typeof refund>[]) => splitDue(b, 'full', payers, payments, refunds).rows.find(r => r.id === 'p2')!.nowPesewas

  it.each([['processed', 'late_payment'], ['pending', 'late_payment'], ['processed', 'overpaid']])('a refund in full (%s, %s): he is asked for the GH₵200 his share rose by', (status, reason) => {
    expect(kwame([share, late], [refund(status, reason)])).toBe(20_000)
  })
  it('one held for a person to refund counts as nothing too (D268)', () => {
    expect(kwame([share, { ...late, refundHeldAt: '2026-12-24T08:00:00Z' }], [])).toBe(20_000)
  })
  it.each([['failed', 'late_payment', 20_000], ['processed', 'admin', 20_000], ['processed', 'cancelled', 20_000]])('a refund that failed, or for the guest\'s own reasons, doesn\'t ask again (%s, %s, %i)', (status, reason, amount) => {
    expect(kwame([share, late], [refund(status, reason, amount)])).toBe(0)
  })
  it('part of a payment sent back as extra: only what we kept counts', () => {
    // His first checkout (GH₵300, his old share) and his second (GH₵500, his new one) both went through; GH₵300 of the second went back.
    // Then he took on another GH₵300: we hold GH₵500 of his GH₵800
    const two: SplitPayment[] = [share, { ...late, amountPesewas: 50_000 }]
    const took = withChanges(payers, [{ id: 'p2', sharePesewas: 80_000 }])
    const back = [refund('processed', 'overpaid', 30_000)]
    expect(splitDue(b, 'full', took, two, back).rows.find(r => r.id === 'p2')!.nowPesewas).toBe(30_000)
    expect(splitProgress(took, two, back).rows.find(r => r.id === 'p2')).toMatchObject({ paidPesewas: 50_000, leftPesewas: 30_000 })
  })
  it('a booking is paid in full only when every share is, never on one payer\'s extra', () => {
    // GH₵1,000 in two shares, deposit parts of GH₵350: Ama's two checkouts both went through and GH₵200 went back; Kwame paid his part
    const two = [{ id: 'a', number: 1, status: 'due', sharePesewas: 50_000 }, { id: 'k', number: 2, status: 'due', sharePesewas: 50_000 }]
    const pays: SplitPayment[] = [{ id: 'a1', payerId: 'a', amountPesewas: 35_000, status: 'success' }, { id: 'a2', payerId: 'a', amountPesewas: 35_000, status: 'success' }, { id: 'k1', payerId: 'k', amountPesewas: 35_000, status: 'success' }]
    const back = [{ paymentId: 'a2', amountPesewas: 20_000, status: 'processed', reason: 'overpaid' }]
    expect(splitPaidInFull({ totalPesewas: 100_000 }, two, pays, back)).toBe(false)
    expect(splitPaidInFull({ totalPesewas: 100_000 }, two, [...pays, { id: 'k2', payerId: 'k', amountPesewas: 15_000, status: 'success' }], back)).toBe(true)
  })
  it('the booking isn\'t ready, nor the share paid or settled, on money sent back', () => {
    const others: SplitPayment[] = [{ id: 'a', payerId: 'p1', amountPesewas: 40_000, status: 'success' }, { id: 'c', payerId: 'p3', amountPesewas: 30_000, status: 'success' }]
    const all = [...others, share, late]
    const back = [refund('processed', 'late_payment')]
    expect([splitDue(b, 'full', payers, all, []).ready, splitDue(b, 'full', payers, all, back).ready]).toEqual([true, false])
    expect([paidTowardShares(payers, all, []), paidTowardShares(payers, all, back)]).toEqual([120_000, 100_000])
    expect(splitProgress(payers, all, back).rows.find(r => r.id === 'p2')).toMatchObject({ paidPesewas: 30_000, leftPesewas: 20_000 })
    expect(coverShare(payers, all, back, 2)).toMatchObject({ movedPesewas: 20_000 })
    // Someone whose only payment went back has paid nothing, so they may still drop out
    expect(dropShare(payers, [late], back, 2, 'custom')).toMatchObject({ movedPesewas: 50_000 })
  })
})

describe('a group paying in shares, moved to another day (#965, D393)', () => {
  const payers: SplitPayer[] = [{ id: 'a', number: 1, status: 'due', sharePesewas: 40_000 }, { id: 'b', number: 2, status: 'due', sharePesewas: 20_000 }, { id: 'c', number: 3, status: 'due', sharePesewas: 20_000 }]
  const paid = (id: string, amountPesewas: number, n = 1): SplitPayment => ({ id: `${id}${n}`, payerId: id, amountPesewas, status: 'success' })
  const all = [paid('a', 40_000), paid('b', 20_000), paid('c', 20_000)]
  const after = (r: ReturnType<typeof sharesAfterMove>, from = payers) => 'error' in r ? r.error : withChanges(from, r.changes).map(p => p.sharePesewas)

  it('dearer, the organiser pays: only their share grows, and only they are asked', () => {
    const r = sharesAfterMove(payers, all, [], 86_000, 'organiser')
    expect(after(r)).toEqual([46_000, 20_000, 20_000])
    expect(r).toMatchObject({ parts: [{ number: 1, changePesewas: 6_000 }] })
  })

  it('dearer, everyone pays: by share, adding up to the pesewa', () => {
    expect(after(sharesAfterMove(payers, all, [], 86_000, 'everyone'))).toEqual([43_000, 21_500, 21_500])
    const odd = after(sharesAfterMove(payers, all, [], 80_501, 'everyone')) as number[]
    expect(odd.reduce((n, x) => n + x, 0)).toBe(80_501)
  })

  it('someone who dropped out or was covered is asked for nothing', () => {
    const from = [payers[0]!, { ...payers[1]!, status: 'covered', sharePesewas: 5_000 }, { ...payers[2]!, status: 'dropped', sharePesewas: null }]
    expect(after(sharesAfterMove(from, [paid('a', 40_000), paid('b', 5_000)], [], 51_000, 'everyone'), from)).toEqual([46_000, 5_000, null])
  })

  it('cheaper: comes off what is still to pay, and nobody goes below what they paid', () => {
    const some = [paid('a', 40_000), paid('b', 10_000)]
    // GH₵300 is still to pay, 100 by b and 200 by c: GH₵150 less halves both
    for (const by of ['organiser', 'everyone'] as const) expect(after(sharesAfterMove(payers, some, [], 65_000, by))).toEqual([40_000, 15_000, 10_000])
    expect(after(sharesAfterMove(payers, some, [], 50_000, 'organiser'))).toEqual([40_000, 10_000, null])
  })

  it('cheaper, with a larger smallest share: what is too small to charge never lands on someone who has paid', () => {
    // b and c owe GH₵60 each; GH₵30 less leaves 45 each, under the smallest share of GH₵50
    const owing = [paid('a', 40_000), paid('b', 14_000), paid('c', 14_000)]
    expect(after(sharesAfterMove(payers, owing, [], 77_000, 'everyone', 5_000))).toEqual([40_000, 23_000, 14_000])
  })

  it('cheaper than what the group has paid is refused, a goodwill given back since included', () => {
    expect(sharesAfterMove(payers, all, [], 79_900, 'everyone')).toHaveProperty('error')
    expect(sharesAfterMove(payers, all, [{ paymentId: 'a1', amountPesewas: 5_000, status: 'processed', reason: 'admin' }], 76_000, 'everyone')).toHaveProperty('error')
  })

  it('the same price changes nothing', () => {
    expect(sharesAfterMove(payers, all, [], 80_000, 'everyone')).toEqual({ changes: [], parts: [] })
  })
})
