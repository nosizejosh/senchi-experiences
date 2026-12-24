/**
 * Split payment's settings and its fixed rules (#548, D191, D192, D193).
 * The settings are checked against their bounds; the deposit phase asks each
 * payer for their deposit part. The fixed rules are tried over many random
 * groups: whatever the settings, method, drop-outs and covers, the shares add
 * up to the total, nobody paid in full is asked again, and refunds never go
 * beyond what was paid.
 */
import { describe, expect, it } from 'vitest'
import { askNow, paysWhenSplit, checkSplitSettings, coverShare, customShares, depositParts, dropShare, effectiveShare, equalShares, overpaidBy, refundByPayer, splitDeadline, splitPaidInFull, splitDue, splitSettingsFrom, SPLIT_DEFAULTS, withChanges, type SplitPayer, type SplitPayment } from '../../../layers/booking/shared/utils/split'

describe('the settings (D191)', () => {
  it('the defaults are D178\'s numbers', () => {
    expect(SPLIT_DEFAULTS).toEqual({ payHours: 24, leadHours: 12, minMinutes: 60, minSharePesewas: 100, chooseMinutes: 15 })
  })
  it('each is a whole number inside its bounds; the time to pay is longer than the least time to offer a split', () => {
    expect(checkSplitSettings({ ...SPLIT_DEFAULTS, payHours: 48 })).toEqual({ settings: { ...SPLIT_DEFAULTS, payHours: 48 } })
    expect(checkSplitSettings({ ...SPLIT_DEFAULTS, minSharePesewas: 99 })).toEqual({ error: 'Smallest share: from GH₵1 to GH₵1,000, in whole pesewas.' })
    expect(checkSplitSettings({ ...SPLIT_DEFAULTS, payHours: 2.5 })).toEqual({ error: 'Hours the group has to pay after splitting: a whole number from 1 to 168.' })
    expect(checkSplitSettings({ ...SPLIT_DEFAULTS, chooseMinutes: 600 })).toEqual({ error: 'Minutes a group booking is held while the organiser chooses how to pay: a whole number from 15 to 120.' })
    expect(checkSplitSettings({ ...SPLIT_DEFAULTS, payHours: 1, minMinutes: 90 })).toEqual({ error: 'The least time to offer a split can\'t be longer than the time the group has to pay.' })
    // A save sends every number; one left out is refused, never filled with its default (D191)
    expect(checkSplitSettings({ payHours: 48 })).toEqual({ error: 'Deadline at least this many hours before the trip: missing. Send every setting.' })
    expect(checkSplitSettings(null)).toEqual({ error: 'Send every setting.' })
    expect(checkSplitSettings({}, true)).toEqual({ settings: SPLIT_DEFAULTS })
  })
  it('a saved value that fails the check is ignored whole', () => {
    expect(splitSettingsFrom({ ...SPLIT_DEFAULTS, payHours: 0 })).toEqual(SPLIT_DEFAULTS)
    expect(splitSettingsFrom(null)).toEqual(SPLIT_DEFAULTS)
  })
  it('the deadline and the smallest share follow the settings', () => {
    const now = new Date('2027-03-01T10:00:00Z')
    expect(splitDeadline(now, '2027-03-10', { ...SPLIT_DEFAULTS, payHours: 48 })?.toISOString()).toBe('2027-03-03T10:00:00.000Z')
    expect(splitDeadline(now, '2027-03-03', { ...SPLIT_DEFAULTS, payHours: 48, leadHours: 24 })?.toISOString()).toBe('2027-03-02T00:00:00.000Z')
    expect(equalShares(1_000, 2, 1_000)).toEqual({ error: 'Every share has to be at least 10 cedis. Split it between fewer people.' })
    expect(equalShares(1_000, 2, 250)).toEqual({ shares: [500, 500] })
  })
})

const payers: SplitPayer[] = [
  { id: 'p1', number: 1, status: 'due', sharePesewas: 41_100 },
  { id: 'p2', number: 2, status: 'due', sharePesewas: 41_100 },
  { id: 'p3', number: 3, status: 'due', sharePesewas: 41_101 }
]
const booking = { status: 'awaiting_payment', depositPesewas: 36_990, totalPesewas: 123_301 }

describe('a split paid by deposit (D192)', () => {
  it('deposit parts are the shares scaled to the deposit, adding up to it', () => {
    const parts = depositParts(payers, 36_990)
    expect(parts.reduce((n, x) => n + x, 0)).toBe(36_990)
    expect(parts).toEqual([12_330, 12_330, 12_330])
  })
  it('while the deposit is collected each owes their part; ready when every part is in', () => {
    let pays: SplitPayment[] = []
    let due = splitDue(booking, 'deposit', payers, pays, [])
    expect(due.phase).toBe('deposit')
    expect(due.rows.map(r => r.nowPesewas)).toEqual([12_330, 12_330, 12_330])
    pays = [{ id: 'pay', payerId: 'p1', amountPesewas: 12_330, status: 'success' }, { id: 'pay', payerId: 'p2', amountPesewas: 12_330, status: 'success' }]
    expect(splitDue(booking, 'deposit', payers, pays, []).ready).toBe(false)
    pays.push({ id: 'pay', payerId: 'p3', amountPesewas: 12_330, status: 'success' })
    due = splitDue(booking, 'deposit', payers, pays, [])
    expect(due.ready).toBe(true)
    // Confirmed: the rest of each share is due
    due = splitDue({ ...booking, status: 'confirmed' }, 'deposit', payers, pays, [])
    expect(due.phase).toBe('share')
    expect(due.rows.map(r => r.nowPesewas)).toEqual([28_770, 28_770, 28_771])
  })
  it('all at once, or a deposit that is the whole total, asks for each share', () => {
    expect(splitDue(booking, 'full', payers, [], []).rows.map(r => r.nowPesewas)).toEqual([41_100, 41_100, 41_101])
    expect(splitDue({ ...booking, depositPesewas: 123_301 }, 'deposit', payers, [], []).phase).toBe('share')
  })
  it('a covered or dropped payer owes nothing now', () => {
    const covered = withChanges(payers, (coverShare(payers, [], [], 3) as { changes: never[] }).changes)
    expect(splitDue(booking, 'deposit', covered, [], []).rows.find(r => r.id === 'p3')?.nowPesewas).toBe(0)
  })
})

/** A small seeded random number generator, so a failure can be repeated */
function rng(seed: number) {
  let x = seed
  return (n: number) => {
    x = (x * 1_103_515_245 + 12_345) % 2_147_483_648
    return x % n
  }
}

describe('the fixed rules hold over many random groups (D193)', () => {
  it('extra money sent back or held never changes what anyone is asked (#690, D283)', () => {
    for (let seed = 1; seed <= 400; seed++) {
      const r = rng(seed)
      const n = 2 + r(6)
      const total = 100 * n + r(500_000)
      const made = equalShares(total, n)
      if ('error' in made) continue
      const ps: SplitPayer[] = made.shares.map((x, i) => ({ id: `p${i + 1}`, number: i + 1, status: 'due', sharePesewas: x }))
      const b = { status: 'confirmed', depositPesewas: null, totalPesewas: total }
      const honest: SplitPayment[] = ps.filter(() => r(2)).map((p, i) => ({ id: `h${i}`, payerId: p.id, amountPesewas: 1 + r(effectiveShare(p)), status: 'success' }))
      const extras: SplitPayment[] = []
      const refunds: Array<{ paymentId: string, amountPesewas: number, status: string, reason: string }> = []
      const real = [...honest]
      for (let i = 0; i < 1 + r(3); i++) {
        const amount = 100 + r(100_000)
        const kind = r(3)
        const x: SplitPayment = { id: `x${i}`, payerId: ps[r(n)]!.id, amountPesewas: amount, status: 'success', refundHeldAt: kind === 0 ? '2026-12-24T08:00:00Z' : null }
        extras.push(x)
        if (kind === 1) refunds.push({ paymentId: x.id, amountPesewas: amount, status: r(2) ? 'processed' : 'pending', reason: r(2) ? 'late_payment' : 'overpaid' })
        // Part of it was theirs: the rest went back
        if (kind === 2) {
          const back = 1 + r(amount - 1)
          refunds.push({ paymentId: x.id, amountPesewas: back, status: 'processed', reason: 'overpaid' })
          real.push({ ...x, id: `r${i}`, amountPesewas: amount - back, refundHeldAt: null })
        }
      }
      expect(splitDue(b, 'full', ps, [...honest, ...extras], refunds)).toEqual(splitDue(b, 'full', ps, real, []))
      expect(splitPaidInFull(b, ps, [...honest, ...extras], refunds)).toBe(splitPaidInFull(b, ps, real, []))
    }
  })
  it('shares always add up to the total; nobody but the organiser is asked again once paid in full; refunds never exceed what was paid', () => {
    for (let seed = 1; seed <= 400; seed++) {
      const r = rng(seed)
      const n = 2 + r(8)
      const total = 100 * n + r(500_000)
      const min = 100 + r(300)
      const made = r(2) ? equalShares(total, n, min) : customShares(total, Array.from({ length: n }, (_, i) => i < n - 1 ? Math.floor(total / n) : total - Math.floor(total / n) * (n - 1)), min)
      if ('error' in made) continue
      let ps: SplitPayer[] = made.shares.map((s, i) => ({ id: `p${i + 1}`, number: i + 1, status: 'due', sharePesewas: s }))
      const pays: SplitPayment[] = []
      for (let step = 0; step < 6; step++) {
        const who = ps[r(ps.length)]!
        const move = r(3)
        if (move === 0 && who.status === 'due') {
          const left = effectiveShare(who) - pays.filter(p => p.payerId === who.id).reduce((t, p) => t + p.amountPesewas, 0)
          if (left > 0) pays.push({ id: 'pay', payerId: who.id, amountPesewas: left, status: 'success' })
        }
        else {
          // The organiser who booked (payer 1) is the one who takes on what nobody else can: covering, a custom split, or nobody else owing
          const paidInFull = ps.filter(p => p.number > 1 && p.status === 'due' && pays.filter(x => x.payerId === p.id).reduce((t, x) => t + x.amountPesewas, 0) >= effectiveShare(p)).map(p => [p.id, effectiveShare(p)] as const)
          const out = move === 1 ? dropShare(ps, pays, [], who.number, r(2) ? 'equal' : 'custom') : coverShare(ps, pays, [], who.number)
          if ('changes' in out) {
            ps = withChanges(ps, out.changes)
            // Nobody but the organiser who had paid in full is asked for more
            for (const [id, share] of paidInFull) expect(effectiveShare(ps.find(p => p.id === id)!)).toBe(share)
          }
        }
        expect(ps.reduce((t, p) => t + effectiveShare(p), 0)).toBe(total)
      }
      const paid = pays.reduce((t, p) => t + p.amountPesewas, 0)
      const back = refundByPayer(r(paid + 1), ps.map(p => ({ payerId: p.id, refundable: pays.filter(x => x.payerId === p.id).reduce((t, x) => t + x.amountPesewas, 0) })))
      for (const p of ps) expect(back.get(p.id) ?? 0).toBeLessThanOrEqual(pays.filter(x => x.payerId === p.id).reduce((t, x) => t + x.amountPesewas, 0))
      expect([...back.values()].reduce((t, x) => t + x, 0)).toBeLessThanOrEqual(paid)
    }
  })
})

describe('paying by deposit, over many random groups (D192, D193)', () => {
  const paidOf = (pays: SplitPayment[], id: string) => pays.filter(p => p.payerId === id).reduce((t, p) => t + p.amountPesewas, 0)
  it('the parts add up to the deposit whatever order the payers come in; no charge is under the smallest share unless it is all that is left; paying what is asked confirms it, then pays it', () => {
    for (let seed = 1; seed <= 400; seed++) {
      const r = rng(seed)
      const n = 2 + r(8)
      const min = 100 + r(300)
      const total = min * n + r(400_000)
      // Uneven shares, each at least the smallest share
      const weights = Array.from({ length: n }, () => 1 + r(9))
      const spare = total - min * n
      const extra = weights.map(w => Math.floor(spare * w / weights.reduce((a, b) => a + b, 0)))
      extra[0]! += spare - extra.reduce((a, b) => a + b, 0)
      const ps: SplitPayer[] = extra.map((e, i) => ({ id: `p${i + 1}`, number: i + 1, status: 'due', sharePesewas: min + e }))
      const deposit = 1 + r(total - 1)
      const b = { status: 'awaiting_payment', depositPesewas: deposit, totalPesewas: total }

      const parts = depositParts(ps, deposit)
      expect(parts.reduce((t, x) => t + x, 0)).toBe(deposit)
      const shuffled = [...ps].sort(() => r(3) - 1)
      const again = depositParts(shuffled, deposit)
      for (const [i, p] of shuffled.entries()) expect(again[i]).toBe(parts[ps.indexOf(p)])

      const pays: SplitPayment[] = []
      const askedOk = (rows: ReturnType<typeof splitDue>['rows']) => rows.forEach((row) => {
        const left = effectiveShare(ps.find(p => p.id === row.id)!) - paidOf(pays, row.id)
        expect(row.nowPesewas).toBeLessThanOrEqual(Math.max(0, left))
        if (row.nowPesewas > 0) expect(row.nowPesewas >= min || row.nowPesewas === left).toBe(true)
        // What's left after paying it is none, or at least the smallest share
        if (row.nowPesewas > 0) expect(left - row.nowPesewas === 0 || left - row.nowPesewas >= min).toBe(true)
      })
      let due = splitDue(b, 'deposit', ps, pays, [], min)
      expect(due.phase).toBe('deposit')
      askedOk(due.rows)
      // Everyone but the last pays what they're asked, in random order: not ready yet unless the last's part is nothing
      const order = [...ps].sort(() => r(3) - 1)
      for (const p of order.slice(0, -1)) {
        const ask = due.rows.find(x => x.id === p.id)!.nowPesewas
        if (ask > 0) pays.push({ id: 'pay', payerId: p.id, amountPesewas: ask, status: 'success' })
      }
      const last = order.at(-1)!
      due = splitDue(b, 'deposit', ps, pays, [], min)
      expect(due.ready).toBe(due.rows.find(x => x.id === last.id)!.targetPesewas === 0)
      const lastAsk = due.rows.find(x => x.id === last.id)!.nowPesewas
      if (lastAsk > 0) pays.push({ id: 'pay', payerId: last.id, amountPesewas: lastAsk, status: 'success' })
      expect(splitDue(b, 'deposit', ps, pays, [], min).ready).toBe(true)

      // Confirmed: each is asked for the rest of their share, and paying it all completes every share
      const after = { ...b, status: 'confirmed' }
      due = splitDue(after, 'deposit', ps, pays, [], min)
      expect(due.phase).toBe('share')
      askedOk(due.rows)
      for (const row of due.rows) if (row.nowPesewas > 0) pays.push({ id: 'pay', payerId: row.id, amountPesewas: row.nowPesewas, status: 'success' })
      for (const p of ps) expect(paidOf(pays, p.id)).toBe(effectiveShare(p))
      expect(splitDue(after, 'deposit', ps, pays, [], min).ready).toBe(true)

      // Money beyond a share goes back to whoever paid it
      const over = ps[r(n)]!
      const more = 1 + r(5_000)
      pays.push({ id: 'pay', payerId: over.id, amountPesewas: more, status: 'success' })
      expect(overpaidBy(over, pays)).toBe(more)

      // Refunds go back in proportion to what each paid, to the pesewa
      const paidAll = pays.reduce((t, p) => t + p.amountPesewas, 0)
      const amount = 1 + r(paidAll)
      const back = refundByPayer(amount, ps.map(p => ({ payerId: p.id, refundable: paidOf(pays, p.id) })))
      expect([...back.values()].reduce((t, x) => t + x, 0)).toBe(amount)
      for (const p of ps) expect(Math.abs((back.get(p.id) ?? 0) - amount * paidOf(pays, p.id) / paidAll)).toBeLessThan(1)
    }
  })

  it('a charge is never a few pesewas: under the smallest share it becomes the smallest share, or the whole share left', () => {
    expect(askNow(30, 100, 100)).toBe(100)
    expect(askNow(36, 120, 100)).toBe(120)
    expect(askNow(3, 50_000, 100)).toBe(100)
    expect(askNow(12_330, 41_100, 100)).toBe(12_330)
    expect(askNow(41_050, 41_100, 100)).toBe(41_100)
    expect(askNow(0, 500, 100)).toBe(0)
  })
})

describe('a deposit split only when the balance comes after the deadline (D192)', () => {
  const deadline = new Date('2027-03-02T15:00:00Z')
  const b = { depositPesewas: 30_000, totalPesewas: 100_000, balanceDueDate: '2027-03-10' }
  it('pays by deposit when the occasion says so and the balance date is after the deadline\'s day', () => {
    expect(paysWhenSplit('deposit', b, deadline)).toBe('deposit')
    expect(paysWhenSplit('full', b, deadline)).toBe('full')
  })
  it('pays all at once when the balance date is on or before the deadline\'s day, or the deposit is the whole total', () => {
    expect(paysWhenSplit('deposit', { ...b, balanceDueDate: '2027-03-02' }, deadline)).toBe('full')
    expect(paysWhenSplit('deposit', { ...b, balanceDueDate: '2027-03-01' }, deadline)).toBe('full')
    expect(paysWhenSplit('deposit', { ...b, balanceDueDate: null }, deadline)).toBe('full')
    expect(paysWhenSplit('deposit', { ...b, depositPesewas: 100_000 }, deadline)).toBe('full')
  })
})
